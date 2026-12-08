import uuid
from datetime import datetime

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, or_, select

from app.core.deps import Ctx, CtxDep, get_owned, require
from app.models import Blueprint, BlueprintRevision, Material, Model3D, ModelRevision, RenovationArea, User
from app.routers.projects import read_limited
from app.schemas.common import FileOut, ORM
from app.services import activity
from app.services.files import save_file
from app.services.geometry.builder import build_glb, inspect_glb
from app.services.geometry.floorplan import FloorPlan
from app.services.geometry.sample import sample_plan

router = APIRouter(tags=["models"])
MAX_SCENE_BYTES = 512 * 1024


class ModelRevisionOut(ORM):
    id: uuid.UUID
    model_id: uuid.UUID
    version_number: int
    blueprint_revision_id: uuid.UUID | None
    parent_revision_id: uuid.UUID | None
    source: str
    status: str
    description: str | None
    author_name: str | None = None
    floorplan: dict | None
    scene: dict
    stats: dict
    created_at: datetime
    file: FileOut | None
    blueprint_label: str | None = None


class ModelOut(ORM):
    id: uuid.UUID
    area_id: uuid.UUID
    name: str
    description: str | None
    created_at: datetime
    revisions: list[ModelRevisionOut]


class SampleIn(BaseModel):
    name: str = Field("Sample apartment", min_length=1, max_length=200)


class NewRevisionIn(BaseModel):
    description: str | None = Field(None, max_length=5000)
    floorplan: dict | None = None  # if given, geometry is regenerated from it
    scene: dict | None = None  # material assignments, lighting, cameras


class RevisionMetaIn(BaseModel):
    description: str | None = Field(None, max_length=5000)
    status: str | None = Field(None, pattern="^(draft|in_review|approved|superseded|rejected)$")


class LinkIn(BaseModel):
    blueprint_revision_id: uuid.UUID | None


def _enrich(ctx: Ctx, revs: list[ModelRevision]) -> list[ModelRevisionOut]:
    authors = dict(ctx.db.execute(select(User.id, User.full_name).where(User.id.in_({r.author_id for r in revs if r.author_id}))).all())
    bp_ids = {r.blueprint_revision_id for r in revs if r.blueprint_revision_id}
    labels = {rid: f"{name} v{v}" for rid, v, name in ctx.db.execute(
        select(BlueprintRevision.id, BlueprintRevision.version_number, Blueprint.name).join(Blueprint)
        .where(BlueprintRevision.id.in_(bp_ids))).all()} if bp_ids else {}
    out = []
    for r in revs:
        o = ModelRevisionOut.model_validate(r)
        o.author_name = authors.get(r.author_id)
        o.blueprint_label = labels.get(r.blueprint_revision_id)
        out.append(o)
    return out


def _model_out(ctx: Ctx, m: Model3D) -> ModelOut:
    revs = ctx.db.scalars(select(ModelRevision).where(ModelRevision.model_id == m.id).order_by(ModelRevision.version_number.desc())).all()
    return ModelOut(id=m.id, area_id=m.area_id, name=m.name, description=m.description, created_at=m.created_at, revisions=_enrich(ctx, list(revs)))


def _check_blueprint_link(ctx: Ctx, area_id: uuid.UUID, bp_rev_id: uuid.UUID | None):
    if bp_rev_id is None:
        return
    rev = get_owned(ctx, BlueprintRevision, bp_rev_id)
    if ctx.db.get(Blueprint, rev.blueprint_id).area_id != area_id:
        raise HTTPException(422, "Blueprint revision belongs to a different renovation area")


def _next_version(ctx: Ctx, model_id: uuid.UUID) -> int:
    ctx.db.execute(select(Model3D.id).where(Model3D.id == model_id).with_for_update())
    return (ctx.db.scalar(select(func.max(ModelRevision.version_number)).where(ModelRevision.model_id == model_id)) or 0) + 1


def _parse_plan(data: dict) -> FloorPlan:
    try:
        return FloorPlan.model_validate(data)
    except ValidationError as e:
        raise HTTPException(422, {"message": "Invalid floor plan", "errors": e.errors(include_url=False, include_context=False)})


def _check_scene(scene: dict):
    import json
    if len(json.dumps(scene)) > MAX_SCENE_BYTES:
        raise HTTPException(413, "Scene data too large")
    from app.services.geometry.furniture import CATALOG
    items = scene.get("furniture", [])
    ok = isinstance(items, list) and len(items) <= 500 and all(
        isinstance(f, dict) and f.get("key") in CATALOG and isinstance(f.get("id"), str)
        and isinstance(f.get("position"), list) and len(f["position"]) == 2 and all(isinstance(v, (int, float)) for v in f["position"])
        and isinstance(f.get("rotation", 0), (int, float))
        and all(isinstance(k, str) and isinstance(v, str) for k, v in (f.get("materials") or {}).items())
        for f in items)
    if not ok:
        raise HTTPException(422, "Invalid furniture list: each item needs id, a catalogue key, position [x, y] and rotation")


@router.get("/areas/{area_id}/models", response_model=list[ModelOut])
def list_models(area_id: uuid.UUID, ctx: CtxDep):
    get_owned(ctx, RenovationArea, area_id)
    return [_model_out(ctx, m) for m in ctx.db.scalars(select(Model3D).where(Model3D.area_id == area_id).order_by(Model3D.created_at))]


@router.post("/areas/{area_id}/models/sample", response_model=ModelOut, status_code=201)
def create_sample_model(area_id: uuid.UUID, body: SampleIn, ctx: Ctx = require("designer")):
    """Demo geometry for exercising the 3D studio. Never linked to a blueprint revision."""
    area = get_owned(ctx, RenovationArea, area_id)
    plan = FloorPlan.model_validate(sample_plan())
    glb, stats = build_glb(plan)
    m = Model3D(company_id=ctx.company_id, area_id=area_id, name=body.name, description="Sample geometry (not from a blueprint)")
    ctx.db.add(m)
    ctx.db.flush()
    f = save_file(ctx, glb, "sample.glb", "model", "model/gltf-binary")
    ctx.db.flush()
    rev = ModelRevision(company_id=ctx.company_id, model_id=m.id, version_number=1, file_id=f.id, source="sample",
                        description="Sample model for testing the 3D studio", author_id=ctx.user.id,
                        floorplan=plan.model_dump(mode="json"), scene={}, stats=stats)
    ctx.db.add(rev)
    ctx.db.flush()
    activity.log(ctx, "model.created", "model_revision", rev.id, f"Added sample model {m.name}", project_id=area.project_id)
    ctx.db.commit()
    return _model_out(ctx, m)


@router.post("/areas/{area_id}/models/upload", response_model=ModelOut, status_code=201)
async def upload_model(area_id: uuid.UUID, file: UploadFile = File(...), name: str = Form(..., min_length=1, max_length=200),
                       description: str | None = Form(None, max_length=5000), blueprint_revision_id: uuid.UUID | None = Form(None),
                       ctx: Ctx = require("designer")):
    area = get_owned(ctx, RenovationArea, area_id)
    _check_blueprint_link(ctx, area_id, blueprint_revision_id)
    data = await read_limited(file)
    try:
        stats = inspect_glb(data)
    except ValueError as e:
        raise HTTPException(415, str(e))
    m = Model3D(company_id=ctx.company_id, area_id=area_id, name=name.strip(), description=description)
    ctx.db.add(m)
    ctx.db.flush()
    f = save_file(ctx, data, file.filename or "model.glb", "model", "model/gltf-binary")
    ctx.db.flush()
    rev = ModelRevision(company_id=ctx.company_id, model_id=m.id, version_number=1, file_id=f.id, source="upload",
                        blueprint_revision_id=blueprint_revision_id, description=description or "Uploaded model",
                        author_id=ctx.user.id, scene={}, stats=stats)
    ctx.db.add(rev)
    ctx.db.flush()
    activity.log(ctx, "model.uploaded", "model_revision", rev.id, f"Uploaded 3D model {m.name}", project_id=area.project_id)
    ctx.db.commit()
    return _model_out(ctx, m)


@router.get("/models/{model_id}", response_model=ModelOut)
def get_model(model_id: uuid.UUID, ctx: CtxDep):
    return _model_out(ctx, get_owned(ctx, Model3D, model_id))


@router.get("/model-revisions/{revision_id}", response_model=ModelRevisionOut)
def get_model_revision(revision_id: uuid.UUID, ctx: CtxDep):
    return _enrich(ctx, [get_owned(ctx, ModelRevision, revision_id)])[0]


@router.post("/model-revisions/{revision_id}/revisions", response_model=ModelRevisionOut, status_code=201)
def create_child_revision(revision_id: uuid.UUID, body: NewRevisionIn, ctx: Ctx = require("designer")):
    """Saves edits as a NEW revision whose parent is `revision_id`. The parent is never modified."""
    parent = get_owned(ctx, ModelRevision, revision_id)
    model = ctx.db.get(Model3D, parent.model_id)
    file_id, stats, floorplan, source = parent.file_id, dict(parent.stats or {}), parent.floorplan, parent.source
    if body.floorplan is not None:
        plan = _parse_plan(body.floorplan)
        glb, stats = build_glb(plan)
        f = save_file(ctx, glb, "model.glb", "model", "model/gltf-binary")
        ctx.db.flush()
        file_id, floorplan = f.id, plan.model_dump(mode="json")
        # Corrections keep the origin label: an edited sample is still not from a blueprint, and a corrected
        # reconstruction is still blueprint-derived (per-element provenance records what a person changed).
        source = parent.source if parent.source in ("sample", "reconstruction") else "floorplan_editor"
    scene = body.scene if body.scene is not None else dict(parent.scene or {})
    _check_scene(scene)
    rev = ModelRevision(company_id=ctx.company_id, model_id=model.id, version_number=_next_version(ctx, model.id),
                        blueprint_revision_id=parent.blueprint_revision_id, parent_revision_id=parent.id, file_id=file_id,
                        source=source, description=body.description, author_id=ctx.user.id, floorplan=floorplan,
                        scene=scene, stats=stats)
    ctx.db.add(rev)
    ctx.db.flush()
    area = ctx.db.get(RenovationArea, model.area_id)
    activity.log(ctx, "model.revised", "model_revision", rev.id, f"Saved {model.name} v{rev.version_number}", project_id=area.project_id)
    ctx.db.commit()
    return _enrich(ctx, [rev])[0]


@router.patch("/model-revisions/{revision_id}", response_model=ModelRevisionOut)
def update_model_revision_meta(revision_id: uuid.UUID, body: RevisionMetaIn, ctx: Ctx = require("designer")):
    rev = get_owned(ctx, ModelRevision, revision_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("status") == "approved":
        for other in ctx.db.scalars(select(ModelRevision).where(ModelRevision.model_id == rev.model_id,
                                                                ModelRevision.status == "approved", ModelRevision.id != rev.id)):
            other.status = "superseded"
    for k, v in data.items():
        setattr(rev, k, v)
    ctx.db.commit()
    return _enrich(ctx, [rev])[0]


@router.put("/model-revisions/{revision_id}/blueprint-link", response_model=ModelRevisionOut)
def link_blueprint(revision_id: uuid.UUID, body: LinkIn, ctx: Ctx = require("designer")):
    rev = get_owned(ctx, ModelRevision, revision_id)
    if rev.source == "sample" and body.blueprint_revision_id:
        raise HTTPException(422, "Sample models cannot be linked to a blueprint revision: they were not derived from one")
    model = ctx.db.get(Model3D, rev.model_id)
    _check_blueprint_link(ctx, model.area_id, body.blueprint_revision_id)
    rev.blueprint_revision_id = body.blueprint_revision_id
    ctx.db.commit()
    return _enrich(ctx, [rev])[0]


class MaterialOut(ORM):
    id: uuid.UUID
    key: str
    name: str
    category: str
    params: dict
    builtin: bool = False


@router.get("/materials", response_model=list[MaterialOut])
def list_materials(ctx: CtxDep):
    rows = ctx.db.scalars(select(Material).where(or_(Material.company_id.is_(None), Material.company_id == ctx.company_id))
                          .order_by(Material.category, Material.name)).all()
    out = []
    for r in rows:
        o = MaterialOut.model_validate(r)
        o.builtin = r.company_id is None
        out.append(o)
    return out

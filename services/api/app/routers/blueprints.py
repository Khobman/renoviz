import uuid
from datetime import datetime

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.core.deps import Ctx, CtxDep, get_owned, require
from app.models import Blueprint, BlueprintRevision, Model3D, ModelRevision, RenovationArea, User
from app.models.blueprints import REVISION_STATUSES
from app.routers.projects import read_limited
from app.schemas.common import FileOut, ORM
from app.services import activity
from app.services.blueprints.ingest import UnsupportedBlueprint, ingest
from app.services.files import save_file

router = APIRouter(tags=["blueprints"])
DRAWING_RE = "^(floor_plan|elevation|section|detail|site_plan|other)$"
STATUS_RE = "^(" + "|".join(REVISION_STATUSES) + ")$"


class LinkedModel(BaseModel):
    model_id: uuid.UUID
    model_revision_id: uuid.UUID
    model_name: str
    version_number: int
    source: str


class RevisionOut(ORM):
    id: uuid.UUID
    blueprint_id: uuid.UUID
    version_number: int
    description: str | None
    status: str
    origin: str
    parent_revision_id: uuid.UUID | None
    author_id: uuid.UUID | None
    author_name: str | None = None
    page_count: int | None
    preview_width: int | None
    preview_height: int | None
    processing: dict
    created_at: datetime
    file: FileOut
    preview_file: FileOut | None
    linked_models: list[LinkedModel] = []


class BlueprintOut(ORM):
    id: uuid.UUID
    area_id: uuid.UUID
    project_id: uuid.UUID | None = None
    area_name: str | None = None
    name: str
    description: str | None
    drawing_type: str
    created_at: datetime
    updated_at: datetime
    revisions: list[RevisionOut]


class BlueprintUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    description: str | None = Field(None, max_length=5000)
    drawing_type: str | None = Field(None, pattern=DRAWING_RE)


class RevisionUpdate(BaseModel):
    description: str | None = Field(None, max_length=5000)
    status: str | None = Field(None, pattern=STATUS_RE)


def _enrich(ctx: Ctx, revs: list[BlueprintRevision]) -> list[RevisionOut]:
    if not revs:
        return []
    ids = [r.id for r in revs]
    authors = dict(ctx.db.execute(select(User.id, User.full_name).where(User.id.in_({r.author_id for r in revs if r.author_id}))).all())
    links = ctx.db.execute(
        select(ModelRevision.blueprint_revision_id, ModelRevision.id, ModelRevision.version_number, ModelRevision.source, Model3D.id, Model3D.name)
        .join(Model3D).where(ModelRevision.blueprint_revision_id.in_(ids)).order_by(ModelRevision.created_at)
    ).all()
    out = []
    for r in revs:
        o = RevisionOut.model_validate(r)
        o.author_name = authors.get(r.author_id)
        o.linked_models = [LinkedModel(model_id=mid, model_revision_id=rid, model_name=mname, version_number=v, source=src)
                           for brid, rid, v, src, mid, mname in links if brid == r.id]
        out.append(o)
    return out


def _blueprint_out(ctx: Ctx, bp: Blueprint) -> BlueprintOut:
    revs = ctx.db.scalars(select(BlueprintRevision).where(BlueprintRevision.blueprint_id == bp.id)
                          .order_by(BlueprintRevision.version_number.desc())).all()
    area = ctx.db.get(RenovationArea, bp.area_id)
    return BlueprintOut(id=bp.id, area_id=bp.area_id, project_id=area.project_id, area_name=area.name, name=bp.name, description=bp.description, drawing_type=bp.drawing_type,
                        created_at=bp.created_at, updated_at=bp.updated_at, revisions=_enrich(ctx, list(revs)))


def _project_id(ctx: Ctx, area_id: uuid.UUID) -> uuid.UUID:
    return get_owned(ctx, RenovationArea, area_id).project_id


def _next_version(ctx: Ctx, blueprint_id: uuid.UUID) -> int:
    # Row lock on the blueprint serialises concurrent uploads so version numbers never collide.
    ctx.db.execute(select(Blueprint.id).where(Blueprint.id == blueprint_id).with_for_update())
    return (ctx.db.scalar(select(func.max(BlueprintRevision.version_number)).where(BlueprintRevision.blueprint_id == blueprint_id)) or 0) + 1


async def _create_revision_from_upload(ctx: Ctx, bp: Blueprint, file: UploadFile, description: str | None,
                                       parent_id: uuid.UUID | None) -> BlueprintRevision:
    data = await read_limited(file)
    filename = file.filename or "blueprint"
    try:
        result = ingest(data, filename)
    except UnsupportedBlueprint as e:
        raise HTTPException(415, str(e))
    original = save_file(ctx, data, filename, "blueprint", result.content_type)
    preview = None
    if result.preview:
        preview = save_file(ctx, result.preview, f"{filename.rsplit('.', 1)[0]}_preview.webp", "blueprint_preview", "image/webp")
    ctx.db.flush()
    rev = BlueprintRevision(
        company_id=ctx.company_id, blueprint_id=bp.id, version_number=_next_version(ctx, bp.id), file_id=original.id,
        preview_file_id=preview.id if preview else None, parent_revision_id=parent_id, origin="upload",
        description=description, author_id=ctx.user.id, page_count=result.page_count,
        preview_width=result.preview_size[0] if result.preview_size else None,
        preview_height=result.preview_size[1] if result.preview_size else None,
        processing={k: v for k, v in {**result.processing, "format": result.fmt}.items() if v is not None},
    )
    ctx.db.add(rev)
    ctx.db.flush()
    return rev


@router.get("/areas/{area_id}/blueprints", response_model=list[BlueprintOut])
def list_blueprints(area_id: uuid.UUID, ctx: CtxDep):
    get_owned(ctx, RenovationArea, area_id)
    bps = ctx.db.scalars(select(Blueprint).where(Blueprint.area_id == area_id).order_by(Blueprint.created_at)).all()
    return [_blueprint_out(ctx, bp) for bp in bps]


@router.post("/areas/{area_id}/blueprints", response_model=BlueprintOut, status_code=201)
async def create_blueprint(area_id: uuid.UUID, file: UploadFile = File(...), name: str = Form(..., min_length=1, max_length=200),
                           description: str | None = Form(None, max_length=5000),
                           drawing_type: str = Form("floor_plan", pattern=DRAWING_RE),
                           revision_description: str | None = Form(None, max_length=5000), ctx: Ctx = require("designer")):
    project_id = _project_id(ctx, area_id)
    bp = Blueprint(company_id=ctx.company_id, area_id=area_id, name=name.strip(), description=description, drawing_type=drawing_type)
    ctx.db.add(bp)
    ctx.db.flush()
    rev = await _create_revision_from_upload(ctx, bp, file, revision_description or "Original blueprint", None)
    activity.log(ctx, "blueprint.uploaded", "blueprint_revision", rev.id, f"Uploaded blueprint {bp.name} (v1)", project_id=project_id)
    ctx.db.commit()
    return _blueprint_out(ctx, bp)


@router.get("/blueprints/{blueprint_id}", response_model=BlueprintOut)
def get_blueprint(blueprint_id: uuid.UUID, ctx: CtxDep):
    return _blueprint_out(ctx, get_owned(ctx, Blueprint, blueprint_id))


@router.patch("/blueprints/{blueprint_id}", response_model=BlueprintOut)
def update_blueprint(blueprint_id: uuid.UUID, body: BlueprintUpdate, ctx: Ctx = require("designer")):
    bp = get_owned(ctx, Blueprint, blueprint_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(bp, k, v)
    ctx.db.commit()
    return _blueprint_out(ctx, bp)


@router.post("/blueprints/{blueprint_id}/revisions", response_model=RevisionOut, status_code=201)
async def upload_revision(blueprint_id: uuid.UUID, file: UploadFile = File(...), description: str | None = Form(None, max_length=5000),
                          parent_revision_id: uuid.UUID | None = Form(None), ctx: Ctx = require("designer")):
    bp = get_owned(ctx, Blueprint, blueprint_id)
    if parent_revision_id:
        if get_owned(ctx, BlueprintRevision, parent_revision_id).blueprint_id != bp.id:
            raise HTTPException(422, "Parent revision belongs to a different blueprint")
    else:
        parent_revision_id = ctx.db.scalar(select(BlueprintRevision.id).where(BlueprintRevision.blueprint_id == bp.id)
                                           .order_by(BlueprintRevision.version_number.desc()).limit(1))
    rev = await _create_revision_from_upload(ctx, bp, file, description, parent_revision_id)
    activity.log(ctx, "blueprint.revised", "blueprint_revision", rev.id, f"Uploaded {bp.name} v{rev.version_number}",
                 project_id=_project_id(ctx, bp.area_id))
    ctx.db.commit()
    return _enrich(ctx, [rev])[0]


@router.get("/blueprint-revisions/{revision_id}", response_model=RevisionOut)
def get_revision(revision_id: uuid.UUID, ctx: CtxDep):
    return _enrich(ctx, [get_owned(ctx, BlueprintRevision, revision_id)])[0]


@router.patch("/blueprint-revisions/{revision_id}", response_model=RevisionOut)
def update_revision(revision_id: uuid.UUID, body: RevisionUpdate, ctx: Ctx = require("designer")):
    """Only metadata (description/status) is editable. The file of a revision is immutable."""
    rev = get_owned(ctx, BlueprintRevision, revision_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("status") == "approved" and rev.status != "approved":
        for other in ctx.db.scalars(select(BlueprintRevision).where(
                BlueprintRevision.blueprint_id == rev.blueprint_id, BlueprintRevision.status == "approved",
                BlueprintRevision.id != rev.id)):
            other.status = "superseded"
    for k, v in data.items():
        setattr(rev, k, v)
    bp = ctx.db.get(Blueprint, rev.blueprint_id)
    if "status" in data:
        activity.log(ctx, "blueprint.status", "blueprint_revision", rev.id,
                     f"Marked {bp.name} v{rev.version_number} as {rev.status.replace('_', ' ')}",
                     project_id=_project_id(ctx, bp.area_id))
    ctx.db.commit()
    return _enrich(ctx, [rev])[0]


def _copy_revision(ctx: Ctx, src: BlueprintRevision, origin: str, description: str | None) -> BlueprintRevision:
    """Restore/duplicate: a NEW revision that references the same immutable stored file."""
    rev = BlueprintRevision(
        company_id=ctx.company_id, blueprint_id=src.blueprint_id, version_number=_next_version(ctx, src.blueprint_id),
        file_id=src.file_id, preview_file_id=src.preview_file_id, parent_revision_id=src.id, origin=origin,
        description=description, author_id=ctx.user.id, page_count=src.page_count, preview_width=src.preview_width,
        preview_height=src.preview_height, processing=dict(src.processing or {}),
    )
    ctx.db.add(rev)
    ctx.db.flush()
    return rev


class CopyIn(BaseModel):
    description: str | None = Field(None, max_length=5000)


@router.post("/blueprint-revisions/{revision_id}/restore", response_model=RevisionOut, status_code=201)
def restore_revision(revision_id: uuid.UUID, body: CopyIn | None = None, ctx: Ctx = require("designer")):
    src = get_owned(ctx, BlueprintRevision, revision_id)
    rev = _copy_revision(ctx, src, "restore", (body and body.description) or f"Restored from v{src.version_number}")
    bp = ctx.db.get(Blueprint, src.blueprint_id)
    activity.log(ctx, "blueprint.restored", "blueprint_revision", rev.id,
                 f"Restored {bp.name} v{src.version_number} as v{rev.version_number}", project_id=_project_id(ctx, bp.area_id))
    ctx.db.commit()
    return _enrich(ctx, [rev])[0]


@router.post("/blueprint-revisions/{revision_id}/duplicate", response_model=RevisionOut, status_code=201)
def duplicate_revision(revision_id: uuid.UUID, body: CopyIn | None = None, ctx: Ctx = require("designer")):
    src = get_owned(ctx, BlueprintRevision, revision_id)
    rev = _copy_revision(ctx, src, "duplicate", (body and body.description) or f"Duplicate of v{src.version_number}")
    bp = ctx.db.get(Blueprint, src.blueprint_id)
    activity.log(ctx, "blueprint.duplicated", "blueprint_revision", rev.id,
                 f"Duplicated {bp.name} v{src.version_number} as v{rev.version_number}", project_id=_project_id(ctx, bp.area_id))
    ctx.db.commit()
    return _enrich(ctx, [rev])[0]

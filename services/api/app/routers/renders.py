"""Render jobs. Every render belongs to exactly one model revision (immutable), so an image can always
be traced back to the geometry, materials and lighting it was made from.

engine=browser  - a Three.js capture uploaded by the studio (instant, real-time quality)
engine=blender  - queued; picked up by services/render-worker (Cycles), which calls /api/internal/*
"""
import hmac
import json
import socket
import uuid
from types import SimpleNamespace
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import or_, select

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.deps import DB, Ctx, CtxDep, get_owned, require
from app.core.storage import get_storage
from app.models import Material, Model3D, ModelRevision, Project, Render, RenovationArea, StoredFile, User
from app.routers.files import SAFE_HEADERS
from app.routers.projects import read_limited
from app.schemas.common import FileOut, ORM
from app.services import activity
from app.services.geometry.furniture import CATALOG, build_furniture_glb, catalog
from app.services.files import save_file

router = APIRouter(tags=["renders"])

RESOLUTIONS = {"720p": (1280, 720), "1080p": (1920, 1080), "1440p": (2560, 1440), "4k": (3840, 2160), "square": (1600, 1600), "portrait": (1080, 1350)}
# Sample counts tuned for CPU rendering with denoising (see services/render-worker); a GPU worker can afford more.
QUALITY = {"draft": 32, "standard": 96, "final": 256}


class Camera(BaseModel):
    position: tuple[float, float, float]
    target: tuple[float, float, float]
    fov: float = Field(50, gt=10, lt=120)


class RenderIn(BaseModel):
    camera: Camera
    resolution: str = Field("1080p", pattern="^(" + "|".join(RESOLUTIONS) + ")$")
    quality: str = Field("standard", pattern="^(draft|standard|final)$")
    label: str | None = Field(None, max_length=200)


class RenderOut(ORM):
    id: uuid.UUID
    model_revision_id: uuid.UUID
    engine: str
    status: str
    label: str | None
    camera: dict
    width: int
    height: int
    settings: dict
    error: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    file: FileOut | None
    author_name: str | None = None
    model_name: str | None = None
    version_number: int | None = None
    area_name: str | None = None


def _enrich(ctx_db, renders: list[Render]) -> list[RenderOut]:
    if not renders:
        return []
    rows = ctx_db.execute(
        select(ModelRevision.id, ModelRevision.version_number, Model3D.name, RenovationArea.name)
        .join(Model3D, Model3D.id == ModelRevision.model_id).join(RenovationArea, RenovationArea.id == Model3D.area_id)
        .where(ModelRevision.id.in_({r.model_revision_id for r in renders}))).all()
    info = {rid: (v, mn, an) for rid, v, mn, an in rows}
    authors = dict(ctx_db.execute(select(User.id, User.full_name).where(User.id.in_({r.author_id for r in renders if r.author_id}))).all())
    out = []
    for r in renders:
        o = RenderOut.model_validate(r)
        o.version_number, o.model_name, o.area_name = info.get(r.model_revision_id, (None, None, None))
        o.author_name = authors.get(r.author_id)
        out.append(o)
    return out


# ---------- furniture catalogue ----------

@router.get("/furniture")
def furniture_catalog(ctx: CtxDep):
    return catalog()


@router.get("/furniture/{key}.glb")
def furniture_glb(key: str):
    """Generic parametric geometry, identical for every company, so no auth is needed."""
    if key not in CATALOG:
        raise HTTPException(404, "Unknown furniture item")
    data, _ = build_furniture_glb(key)
    return Response(data, media_type="model/gltf-binary", headers={"Cache-Control": "public, max-age=86400"})


# ---------- renders ----------

@router.post("/model-revisions/{revision_id}/renders", response_model=RenderOut, status_code=201)
def queue_render(revision_id: uuid.UUID, body: RenderIn, ctx: Ctx = require("designer")):
    rev = get_owned(ctx, ModelRevision, revision_id)
    if rev.file_id is None:
        raise HTTPException(422, "This revision has no geometry to render")
    w, h = RESOLUTIONS[body.resolution]
    r = Render(company_id=ctx.company_id, model_revision_id=rev.id, engine="blender", status="queued", camera=body.camera.model_dump(),
               width=w, height=h, label=body.label, author_id=ctx.user.id,
               settings={"quality": body.quality, "samples": QUALITY[body.quality], "resolution": body.resolution})
    ctx.db.add(r)
    ctx.db.flush()
    model = ctx.db.get(Model3D, rev.model_id)
    area = ctx.db.get(RenovationArea, model.area_id)
    activity.log(ctx, "render.queued", "render", r.id, f"Queued {body.quality} render of {model.name} v{rev.version_number}", project_id=area.project_id)
    ctx.db.commit()
    return _enrich(ctx.db, [r])[0]


@router.post("/model-revisions/{revision_id}/renders/browser", response_model=RenderOut, status_code=201)
async def upload_browser_render(revision_id: uuid.UUID, file: UploadFile = File(...), camera: str = Form(..., max_length=2000),
                                width: int = Form(..., gt=0, le=8192), height: int = Form(..., gt=0, le=8192),
                                label: str | None = Form(None, max_length=200), ctx: Ctx = require("designer")):
    rev = get_owned(ctx, ModelRevision, revision_id)
    data = await read_limited(file)
    if not data.startswith(b"\x89PNG"):
        raise HTTPException(415, "Expected a PNG capture")
    try:
        cam = Camera.model_validate(json.loads(camera)).model_dump()
    except Exception:  # noqa: BLE001
        raise HTTPException(422, "Invalid camera")
    sf = save_file(ctx, data, f"preview-v{rev.version_number}.png", "render", "image/png")
    ctx.db.flush()
    now = datetime.now(UTC)
    r = Render(company_id=ctx.company_id, model_revision_id=rev.id, engine="browser", status="done", camera=cam, width=width, height=height,
               file_id=sf.id, label=label, author_id=ctx.user.id, settings={"quality": "realtime"}, started_at=now, finished_at=now)
    ctx.db.add(r)
    ctx.db.commit()
    return _enrich(ctx.db, [r])[0]


@router.get("/model-revisions/{revision_id}/renders", response_model=list[RenderOut])
def list_revision_renders(revision_id: uuid.UUID, ctx: CtxDep):
    get_owned(ctx, ModelRevision, revision_id)
    rs = ctx.db.scalars(select(Render).where(Render.model_revision_id == revision_id).order_by(Render.created_at.desc())).all()
    return _enrich(ctx.db, list(rs))


@router.get("/projects/{project_id}/renders", response_model=list[RenderOut])
def list_project_renders(project_id: uuid.UUID, ctx: CtxDep):
    get_owned(ctx, Project, project_id)
    rs = ctx.db.scalars(
        select(Render).join(ModelRevision, ModelRevision.id == Render.model_revision_id).join(Model3D, Model3D.id == ModelRevision.model_id)
        .join(RenovationArea, RenovationArea.id == Model3D.area_id).where(RenovationArea.project_id == project_id)
        .order_by(Render.created_at.desc())).all()
    return _enrich(ctx.db, list(rs))


@router.get("/renders/{render_id}", response_model=RenderOut)
def get_render(render_id: uuid.UUID, ctx: CtxDep):
    return _enrich(ctx.db, [get_owned(ctx, Render, render_id)])[0]


@router.post("/renders/{render_id}/cancel", response_model=RenderOut)
def cancel_render(render_id: uuid.UUID, ctx: Ctx = require("designer")):
    r = get_owned(ctx, Render, render_id)
    if r.status not in ("queued", "running"):
        raise HTTPException(409, f"Render is already {r.status}")
    r.status, r.error, r.finished_at = "failed", "Cancelled by user", datetime.now(UTC)
    ctx.db.commit()
    return _enrich(ctx.db, [r])[0]


# ---------- worker protocol (shared-secret auth, not user sessions) ----------

def _worker(token: str | None):
    expected = get_settings().render_worker_token
    if not expected or not token or not hmac.compare_digest(token, expected):
        raise HTTPException(401, "Invalid worker token")


@router.post("/internal/render-jobs/claim")
def claim_job(db: DB, x_worker_token: str | None = Header(None), x_worker_name: str | None = Header(None)):
    _worker(x_worker_token)
    stale = datetime.now(UTC) - timedelta(minutes=30)
    job = db.scalar(select(Render).where(Render.engine == "blender", or_(Render.status == "queued", (Render.status == "running") & (Render.started_at < stale)))
                    .order_by(Render.created_at).limit(1).with_for_update(skip_locked=True, of=Render))
    if job is None:
        return Response(status_code=204)
    job.status, job.started_at, job.worker = "running", datetime.now(UTC), (x_worker_name or socket.gethostname())[:100]
    rev = db.get(ModelRevision, job.model_revision_id)
    mats = db.scalars(select(Material).where(or_(Material.company_id.is_(None), Material.company_id == job.company_id))).all()
    scene = rev.scene or {}
    furniture_keys = sorted({f["key"] for f in scene.get("furniture", []) if f.get("key") in CATALOG})
    payload = {
        "render_id": str(job.id), "width": job.width, "height": job.height, "camera": job.camera, "settings": job.settings,
        "model_file": f"/api/internal/files/{rev.file_id}", "floorplan": rev.floorplan, "scene": scene,
        "materials": {m.key: m.params for m in mats},
        "furniture": {k: {"url": f"/api/furniture/{k}.glb", "slots": CATALOG[k][3]} for k in furniture_keys},
    }
    db.commit()
    return payload


@router.get("/internal/files/{file_id}")
def worker_file(file_id: uuid.UUID, db: DB, x_worker_token: str | None = Header(None)):
    _worker(x_worker_token)
    sf = db.get(StoredFile, file_id)
    if not sf:
        raise HTTPException(404, "File not found")
    return Response(get_storage().get(sf.storage_key), media_type=sf.content_type)


@router.post("/internal/render-jobs/{render_id}/complete")
async def complete_job(render_id: uuid.UUID, file: UploadFile = File(...), x_worker_token: str | None = Header(None)):
    _worker(x_worker_token)
    data = await file.read(200 * 1024 * 1024)
    if not data.startswith(b"\x89PNG"):
        raise HTTPException(415, "Expected PNG")
    with SessionLocal() as db:
        job = db.get(Render, render_id)
        if job is None or job.status != "running":
            raise HTTPException(409, "Job is not running")
        # save_file only needs db, company_id and an uploader id
        uploader = SimpleNamespace(db=db, company_id=job.company_id, user=SimpleNamespace(id=job.author_id))
        sf = save_file(uploader, data, f"render-{render_id}.png", "render", "image/png")
        db.flush()
        job.file_id, job.status, job.finished_at = sf.id, "done", datetime.now(UTC)
        db.commit()
    return {"ok": True}


class FailIn(BaseModel):
    error: str = Field(max_length=4000)


@router.post("/internal/render-jobs/{render_id}/fail")
def fail_job(render_id: uuid.UUID, body: FailIn, db: DB, x_worker_token: str | None = Header(None)):
    _worker(x_worker_token)
    job = db.get(Render, render_id)
    if job is None:
        raise HTTPException(404, "Job not found")
    job.status, job.error, job.finished_at = "failed", body.error, datetime.now(UTC)
    db.commit()
    return {"ok": True}

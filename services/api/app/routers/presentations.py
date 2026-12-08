"""Client presentations: a share link that shows a client only the content a designer picked.

The link carries a random token; only its SHA-256 hash is stored, so a database leak does not leak links.
Public endpoints (/public/p/{token}/...) never accept ids that are not part of the presentation: every file
served through them is checked against the set of files the presentation references.
"""
import hashlib
import secrets
import threading
import time
import uuid
from collections import defaultdict, deque
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.core.deps import DB, Ctx, require
from app.core.deps import get_owned
from app.models import (ActivityEvent, Comment, Company, Material, Model3D, ModelRevision, Presentation, Project,
                        ProjectDocument, Render, RenovationArea, StoredFile)
from app.routers.files import serve_file
from app.services import activity
from app.services.geometry.furniture import CATALOG, build_furniture_glb

router = APIRouter(tags=["presentations"])

MAX_MODELS, MAX_RENDERS, MAX_COMPARISONS, MAX_COMMENTS = 5, 60, 20, 1000


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------- schemas ----------

class Comparison(BaseModel):
    photo_document_id: uuid.UUID
    render_id: uuid.UUID
    title: str | None = Field(None, max_length=200)


class Content(BaseModel):
    message: str | None = Field(None, max_length=4000)
    model_revision_ids: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_MODELS)
    render_ids: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_RENDERS)
    comparisons: list[Comparison] = Field(default_factory=list, max_length=MAX_COMPARISONS)


class Permissions(BaseModel):
    walkthrough: bool = True
    comments: bool = True
    decision: bool = True  # client can approve / request changes


class PresentationIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: Content = Content()
    permissions: Permissions = Permissions()
    expires_at: datetime | None = None


class PresentationPatch(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=200)
    content: Content | None = None
    permissions: Permissions | None = None
    expires_at: datetime | None = None
    clear_expiry: bool = False
    is_active: bool | None = None


class CommentOut(BaseModel):
    id: uuid.UUID
    author_name: str
    from_client: bool
    body: str
    entity_type: str
    entity_id: uuid.UUID | None
    anchor: dict | None
    created_at: datetime


class PresentationOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    title: str
    is_active: bool
    expired: bool
    permissions: dict
    content: dict
    expires_at: datetime | None
    created_at: datetime
    view_count: int
    last_viewed_at: datetime | None
    comment_count: int = 0
    decision: dict | None = None
    share_token: str | None = None  # only returned once, at creation or when the link is regenerated


def _comment_out(c: Comment) -> CommentOut:
    return CommentOut(id=c.id, author_name=c.author_name, from_client=c.author_user_id is None, body=c.body,
                      entity_type=c.entity_type, entity_id=c.entity_id, anchor=c.anchor, created_at=c.created_at)


def _latest_decision(db, pres_id) -> dict | None:
    c = db.scalar(select(Comment).where(Comment.presentation_id == pres_id, Comment.entity_type == "decision").order_by(Comment.created_at.desc()))
    if not c:
        return None
    return {"decision": (c.anchor or {}).get("decision"), "name": c.author_name, "note": c.body, "at": c.created_at.isoformat()}


def _out(db, p: Presentation, token: str | None = None) -> PresentationOut:
    n = db.scalar(select(func.count()).select_from(Comment).where(Comment.presentation_id == p.id, Comment.entity_type != "decision"))
    return PresentationOut(id=p.id, project_id=p.project_id, title=p.title, is_active=p.is_active, expired=_expired(p),
                           permissions=p.permissions or {}, content=p.content or {}, expires_at=p.expires_at, created_at=p.created_at,
                           view_count=p.view_count or 0, last_viewed_at=p.last_viewed_at, comment_count=n or 0,
                           decision=_latest_decision(db, p.id), share_token=token)


def _expired(p: Presentation) -> bool:
    return p.expires_at is not None and p.expires_at <= datetime.now(UTC)


def _validate_content(ctx: Ctx, project: Project, c: Content) -> dict:
    """Every referenced item must belong to this company *and* this project."""
    area_ids = set(ctx.db.scalars(select(RenovationArea.id).where(RenovationArea.project_id == project.id)))

    def rev_in_project(rev_id) -> ModelRevision:
        rev = ctx.db.get(ModelRevision, rev_id)
        model = ctx.db.get(Model3D, rev.model_id) if rev and rev.company_id == ctx.company_id else None
        if model is None or model.area_id not in area_ids:
            raise HTTPException(422, f"Model revision {rev_id} is not part of this project")
        return rev

    for rid in c.model_revision_ids:
        if rev_in_project(rid).file_id is None:
            raise HTTPException(422, "A selected model revision has no geometry")
    for rid in {*c.render_ids, *(x.render_id for x in c.comparisons)}:
        r = ctx.db.get(Render, rid)
        if r is None or r.company_id != ctx.company_id:
            raise HTTPException(422, f"Render {rid} not found")
        rev_in_project(r.model_revision_id)
        if r.status != "done" or r.file_id is None:
            raise HTTPException(422, "Only finished renders can be shared")
    for cmp in c.comparisons:
        d = ctx.db.get(ProjectDocument, cmp.photo_document_id)
        if d is None or d.company_id != ctx.company_id or d.project_id != project.id or d.doc_type != "site_photo":
            raise HTTPException(422, "Before/after photos must be existing-condition photos of this project")
    return c.model_dump(mode="json")


# ---------- company side ----------

@router.post("/projects/{project_id}/presentations", response_model=PresentationOut, status_code=201)
def create_presentation(project_id: uuid.UUID, body: PresentationIn, ctx: Ctx = require("designer")):
    project = get_owned(ctx, Project, project_id)
    content = _validate_content(ctx, project, body.content)
    token = secrets.token_urlsafe(24)
    p = Presentation(company_id=ctx.company_id, project_id=project.id, title=body.title, token_hash=_hash(token),
                     permissions=body.permissions.model_dump(), content=content, expires_at=body.expires_at, created_by=ctx.user.id)
    ctx.db.add(p)
    ctx.db.flush()
    activity.log(ctx, "presentation.created", "presentation", p.id, f"Created client presentation “{p.title}”", project_id=project.id)
    ctx.db.commit()
    return _out(ctx.db, p, token)


@router.get("/projects/{project_id}/presentations", response_model=list[PresentationOut])
def list_presentations(project_id: uuid.UUID, ctx: Ctx = require("viewer")):
    get_owned(ctx, Project, project_id)
    ps = ctx.db.scalars(select(Presentation).where(Presentation.project_id == project_id, Presentation.company_id == ctx.company_id)
                        .order_by(Presentation.created_at.desc())).all()
    return [_out(ctx.db, p) for p in ps]


@router.patch("/presentations/{presentation_id}", response_model=PresentationOut)
def update_presentation(presentation_id: uuid.UUID, body: PresentationPatch, ctx: Ctx = require("designer")):
    p = get_owned(ctx, Presentation, presentation_id)
    if body.title is not None:
        p.title = body.title
    if body.content is not None:
        p.content = _validate_content(ctx, ctx.db.get(Project, p.project_id), body.content)
    if body.permissions is not None:
        p.permissions = body.permissions.model_dump()
    if body.clear_expiry:
        p.expires_at = None
    elif body.expires_at is not None:
        p.expires_at = body.expires_at
    if body.is_active is not None and body.is_active != p.is_active:
        p.is_active = body.is_active
        activity.log(ctx, "presentation." + ("reactivated" if p.is_active else "revoked"), "presentation", p.id,
                     f"{'Re-enabled' if p.is_active else 'Revoked'} client link “{p.title}”", project_id=p.project_id)
    ctx.db.commit()
    return _out(ctx.db, p)


@router.post("/presentations/{presentation_id}/regenerate-link", response_model=PresentationOut)
def regenerate_link(presentation_id: uuid.UUID, ctx: Ctx = require("designer")):
    """Issue a new link; the old one stops working immediately."""
    p = get_owned(ctx, Presentation, presentation_id)
    token = secrets.token_urlsafe(24)
    p.token_hash = _hash(token)
    activity.log(ctx, "presentation.link_regenerated", "presentation", p.id, f"New link for “{p.title}” (old link disabled)", project_id=p.project_id)
    ctx.db.commit()
    return _out(ctx.db, p, token)


@router.get("/presentations/{presentation_id}/comments", response_model=list[CommentOut])
def presentation_comments(presentation_id: uuid.UUID, ctx: Ctx = require("viewer")):
    p = get_owned(ctx, Presentation, presentation_id)
    cs = ctx.db.scalars(select(Comment).where(Comment.presentation_id == p.id).order_by(Comment.created_at)).all()
    return [_comment_out(c) for c in cs]


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    entity_type: str = Field("general", pattern="^(general|render|model|comparison)$")
    entity_id: uuid.UUID | None = None
    anchor: dict | None = None


@router.post("/presentations/{presentation_id}/comments", response_model=CommentOut, status_code=201)
def reply(presentation_id: uuid.UUID, body: CommentIn, ctx: Ctx = require("designer")):
    p = get_owned(ctx, Presentation, presentation_id)
    c = Comment(company_id=ctx.company_id, project_id=p.project_id, presentation_id=p.id, entity_type=body.entity_type, entity_id=body.entity_id,
                author_user_id=ctx.user.id, author_name=ctx.user.full_name, body=body.body.strip(), anchor=_clean_anchor(body.anchor))
    ctx.db.add(c)
    ctx.db.commit()
    return _comment_out(c)


def _clean_anchor(a: dict | None) -> dict | None:
    """Anchors are a camera pose or a 3D point; keep only small numeric data."""
    if not a:
        return None
    out = {}
    for k in ("position", "target", "point"):
        v = a.get(k)
        if isinstance(v, list) and len(v) == 3 and all(isinstance(x, (int, float)) for x in v):
            out[k] = [float(x) for x in v]
    return out or None


# ---------- public (client) side ----------

def _public(db, token: str) -> Presentation:
    if not (16 <= len(token) <= 64):
        raise HTTPException(404, "This presentation link is not valid")
    p = db.scalar(select(Presentation).where(Presentation.token_hash == _hash(token)))
    if p is None or not p.is_active:
        raise HTTPException(404, "This presentation link is not valid or has been turned off")
    if _expired(p):
        raise HTTPException(410, "This presentation link has expired")
    return p


def _allowed_files(db, p: Presentation) -> set[uuid.UUID]:
    c = p.content or {}
    render_ids = {*c.get("render_ids", []), *(x["render_id"] for x in c.get("comparisons", []))}
    files = set()
    if render_ids:
        files |= set(db.scalars(select(Render.file_id).where(Render.id.in_(render_ids), Render.company_id == p.company_id)))
    photo_ids = [x["photo_document_id"] for x in c.get("comparisons", [])]
    if photo_ids:
        files |= set(db.scalars(select(ProjectDocument.file_id).where(ProjectDocument.id.in_(photo_ids), ProjectDocument.company_id == p.company_id)))
    if (p.permissions or {}).get("walkthrough", True) and c.get("model_revision_ids"):
        files |= set(db.scalars(select(ModelRevision.file_id).where(ModelRevision.id.in_(c["model_revision_ids"]), ModelRevision.company_id == p.company_id)))
    logo = (db.get(Company, p.company_id).branding or {}).get("logo_file_id")
    if logo:
        files.add(uuid.UUID(str(logo)))
    files.discard(None)
    return files


@router.get("/public/p/{token}")
def public_presentation(token: str, db: DB):
    p = _public(db, token)
    p.view_count = (p.view_count or 0) + 1
    p.last_viewed_at = datetime.now(UTC)
    db.commit()
    c = p.content or {}
    perms = {"walkthrough": True, "comments": True, "decision": True, **(p.permissions or {})}
    company = db.get(Company, p.company_id)
    project = db.get(Project, p.project_id)
    furl = lambda fid: f"/api/public/p/{token}/files/{fid}" if fid else None  # noqa: E731

    renders = {}
    rids = {*c.get("render_ids", []), *(x["render_id"] for x in c.get("comparisons", []))}
    if rids:
        rows = db.execute(select(Render, ModelRevision.version_number, Model3D.name, RenovationArea.name)
                          .join(ModelRevision, ModelRevision.id == Render.model_revision_id).join(Model3D, Model3D.id == ModelRevision.model_id)
                          .join(RenovationArea, RenovationArea.id == Model3D.area_id)
                          .where(Render.id.in_(rids), Render.company_id == p.company_id, Render.status == "done")).all()
        for r, v, mn, an in rows:
            renders[str(r.id)] = {"id": str(r.id), "label": r.label, "engine": r.engine, "width": r.width, "height": r.height,
                                  "url": furl(r.file_id), "model_name": mn, "version_number": v, "area_name": an}
    photos = {}
    if c.get("comparisons"):
        for d in db.scalars(select(ProjectDocument).where(ProjectDocument.id.in_([x["photo_document_id"] for x in c["comparisons"]]),
                                                          ProjectDocument.company_id == p.company_id)):
            photos[str(d.id)] = {"title": d.title, "url": furl(d.file_id)}

    models, furniture_keys = [], set()
    if perms["walkthrough"]:
        for rid in c.get("model_revision_ids", []):
            rev = db.get(ModelRevision, uuid.UUID(rid))
            if rev is None or rev.company_id != p.company_id or rev.file_id is None:
                continue
            m = db.get(Model3D, rev.model_id)
            area = db.get(RenovationArea, m.area_id)
            scene = rev.scene or {}
            furniture_keys |= {f["key"] for f in scene.get("furniture", []) if f.get("key") in CATALOG}
            models.append({"id": str(rev.id), "name": m.name, "area_name": area.name, "version_number": rev.version_number, "source": rev.source,
                           "file_url": furl(rev.file_id), "floorplan": rev.floorplan, "scene": scene})
    materials = []
    if models:
        mats = db.scalars(select(Material).where(or_(Material.company_id.is_(None), Material.company_id == p.company_id))).all()
        materials = [{"id": str(m.id), "key": m.key, "name": m.name, "category": m.category, "params": m.params, "builtin": m.company_id is None} for m in mats]
    furniture = []
    for k in sorted(furniture_keys):
        name, cat, _, slots = CATALOG[k]
        furniture.append({"key": k, "name": name, "category": cat, "slots": slots, "dimensions": build_furniture_glb(k)[1]})

    comments = []
    if perms["comments"]:
        comments = [_comment_out(x).model_dump(mode="json") for x in db.scalars(
            select(Comment).where(Comment.presentation_id == p.id, Comment.entity_type != "decision").order_by(Comment.created_at))]
    branding = company.branding or {}
    return {
        "title": p.title, "message": c.get("message"), "permissions": perms,
        "company": {"name": company.name, "website": company.website, "phone": company.phone,
                    "primary_color": branding.get("primary_color"), "accent_color": branding.get("accent_color"),
                    "tagline": branding.get("tagline"), "logo_url": furl(branding.get("logo_file_id"))},
        "project": {"name": project.name, "location": project.location},
        "renders": [renders[str(r)] for r in c.get("render_ids", []) if str(r) in renders],
        "comparisons": [{"title": x.get("title"), "before": photos.get(str(x["photo_document_id"])), "after": renders.get(str(x["render_id"]))}
                        for x in c.get("comparisons", []) if str(x["photo_document_id"]) in photos and str(x["render_id"]) in renders],
        "models": models, "materials": materials, "furniture": furniture, "comments": comments,
        "decision": _latest_decision(db, p.id) if perms["decision"] else None,
    }


@router.get("/public/p/{token}/files/{file_id}")
def public_file(token: str, file_id: uuid.UUID, db: DB, download: bool = False):
    p = _public(db, token)
    if file_id not in _allowed_files(db, p):
        raise HTTPException(404, "File not found")
    sf = db.get(StoredFile, file_id)
    if sf is None or sf.company_id != p.company_id:
        raise HTTPException(404, "File not found")
    return serve_file(sf, download, cache="private, max-age=3600")


class PublicCommentIn(CommentIn):
    name: str = Field(min_length=1, max_length=100)


class DecisionIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    decision: str = Field(pattern="^(approved|changes_requested)$")
    note: str = Field("", max_length=2000)


def _client_event(db, p: Presentation, action: str, summary: str, entity_id):
    db.add(ActivityEvent(company_id=p.company_id, project_id=p.project_id, actor_id=None, action=action,
                         entity_type="presentation", entity_id=entity_id, summary=summary[:500], data={"presentation_id": str(p.id)}))


# Best-effort, in-process rate limits for the unauthenticated write endpoints (per API instance).
# Per visitor: 10 posts / 10 min. Per presentation (all visitors): 60 posts / hour.
_hits: dict[str, deque] = defaultdict(deque)
_hits_lock = threading.Lock()
LIMITS = ((10, 600, "visitor"), (60, 3600, "presentation"))


def _rate_limit(request: Request, p: Presentation):
    fwd = request.headers.get("x-forwarded-for", "")
    ip = (fwd.split(",")[0].strip() if fwd else "") or (request.client.host if request.client else "?")
    now = time.monotonic()
    keys = ((f"v:{p.id}:{ip}", *LIMITS[0]), (f"p:{p.id}", *LIMITS[1]))
    with _hits_lock:
        for key, limit, window, _ in keys:
            q = _hits[key]
            while q and now - q[0] > window:
                q.popleft()
            if len(q) >= limit:
                raise HTTPException(429, "Too many messages in a short time. Please try again in a few minutes.")
        for key, *_ in keys:
            _hits[key].append(now)


def _count_guard(db, p: Presentation):
    n = db.scalar(select(func.count()).select_from(Comment).where(Comment.presentation_id == p.id))
    if n >= MAX_COMMENTS:
        raise HTTPException(429, "This presentation has reached its comment limit")


@router.post("/public/p/{token}/comments", status_code=201)
def public_comment(token: str, body: PublicCommentIn, db: DB, request: Request):
    p = _public(db, token)
    if not (p.permissions or {}).get("comments", True):
        raise HTTPException(403, "Comments are turned off for this presentation")
    _count_guard(db, p)
    _rate_limit(request, p)
    c = Comment(company_id=p.company_id, project_id=p.project_id, presentation_id=p.id, entity_type=body.entity_type, entity_id=body.entity_id,
                author_user_id=None, author_name=body.name.strip(), body=body.body.strip(), anchor=_clean_anchor(body.anchor))
    db.add(c)
    _client_event(db, p, "presentation.comment", f"{c.author_name} commented on “{p.title}”: {c.body[:120]}", p.id)
    db.commit()
    return _comment_out(c).model_dump(mode="json")


@router.post("/public/p/{token}/decision", status_code=201)
def public_decision(token: str, body: DecisionIn, db: DB, request: Request):
    p = _public(db, token)
    if not (p.permissions or {}).get("decision", True):
        raise HTTPException(403, "Approvals are turned off for this presentation")
    _count_guard(db, p)
    _rate_limit(request, p)
    c = Comment(company_id=p.company_id, project_id=p.project_id, presentation_id=p.id, entity_type="decision", entity_id=None,
                author_user_id=None, author_name=body.name.strip(), body=body.note.strip(), anchor={"decision": body.decision})
    db.add(c)
    label = "approved" if body.decision == "approved" else "requested changes to"
    _client_event(db, p, f"presentation.{body.decision}", f"{c.author_name} {label} “{p.title}”", p.id)
    db.commit()
    return _latest_decision(db, p.id)

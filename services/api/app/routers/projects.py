import uuid
from datetime import datetime

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.core.config import get_settings
from app.core.deps import Ctx, CtxDep, get_owned, require
from app.models import (
    ActivityEvent, Blueprint, BlueprintRevision, Client, Membership, Model3D, ModelRevision, Project,
    ProjectDocument, ProjectMember, RenovationArea, User,
)
from app.models.projects import PROJECT_CATEGORIES, PROJECT_STATUSES
from app.schemas.common import ClientIn, ClientOut, FileOut, ORM
from app.services import activity
from app.services.files import save_file

router = APIRouter(prefix="/projects", tags=["projects"])

STATUS_RE = "^(" + "|".join(PROJECT_STATUSES) + ")$"
CATEGORY_RE = "^(" + "|".join(PROJECT_CATEGORIES) + ")$"


class AreaIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(None, max_length=5000)


class AreaOut(ORM):
    id: uuid.UUID
    name: str
    description: str | None
    sort_order: int
    created_at: datetime


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    client_id: uuid.UUID | None = None
    new_client: ClientIn | None = None
    location: str | None = Field(None, max_length=500)
    description: str | None = Field(None, max_length=10000)
    category: str = Field("other", pattern=CATEGORY_RE)
    status: str = Field("design", pattern=STATUS_RE)
    notes: str | None = Field(None, max_length=20000)
    areas: list[AreaIn] = Field(default_factory=list, max_length=30)


class ProjectUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    client_id: uuid.UUID | None = None
    location: str | None = Field(None, max_length=500)
    description: str | None = Field(None, max_length=10000)
    category: str | None = Field(None, pattern=CATEGORY_RE)
    status: str | None = Field(None, pattern=STATUS_RE)
    notes: str | None = Field(None, max_length=20000)


class ProjectCard(BaseModel):
    id: uuid.UUID
    name: str
    client_name: str | None
    category: str
    status: str
    location: str | None
    thumbnail_file_id: uuid.UUID | None
    current_revision: str | None
    area_count: int
    updated_at: datetime
    created_at: datetime


class MemberOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: str
    role: str


class DocumentOut(ORM):
    id: uuid.UUID
    title: str
    description: str | None
    doc_type: str
    area_id: uuid.UUID | None
    created_at: datetime
    file: FileOut


class ProjectDetail(BaseModel):
    id: uuid.UUID
    name: str
    client: ClientOut | None
    location: str | None
    description: str | None
    category: str
    status: str
    notes: str | None
    created_at: datetime
    updated_at: datetime
    areas: list[AreaOut]
    members: list[MemberOut]
    counts: dict[str, int]


class ActivityOut(ORM):
    id: uuid.UUID
    project_id: uuid.UUID | None
    action: str
    entity_type: str
    entity_id: uuid.UUID | None
    summary: str
    created_at: datetime
    actor_name: str | None = None


def project_cards(ctx: Ctx, projects: list[Project]) -> list[ProjectCard]:
    """Builds dashboard cards: thumbnail = newest blueprint preview; revision = newest blueprint version."""
    if not projects:
        return []
    ids = [p.id for p in projects]
    latest = ctx.db.execute(
        select(RenovationArea.project_id, BlueprintRevision.preview_file_id, BlueprintRevision.version_number,
               Blueprint.name, RenovationArea.name)
        .join(Blueprint, Blueprint.area_id == RenovationArea.id)
        .join(BlueprintRevision, BlueprintRevision.blueprint_id == Blueprint.id)
        .where(RenovationArea.project_id.in_(ids))
        .order_by(BlueprintRevision.created_at.desc())
    ).all()
    thumb: dict[uuid.UUID, uuid.UUID] = {}
    rev: dict[uuid.UUID, str] = {}
    for pid, preview, ver, bp_name, area_name in latest:
        if pid not in rev:
            rev[pid] = f"{area_name} · {bp_name} v{ver}"
        if pid not in thumb and preview:
            thumb[pid] = preview
    area_counts = dict(ctx.db.execute(
        select(RenovationArea.project_id, func.count()).where(RenovationArea.project_id.in_(ids)).group_by(RenovationArea.project_id)
    ).all())
    return [ProjectCard(
        id=p.id, name=p.name, client_name=p.client.name if p.client else None, category=p.category, status=p.status,
        location=p.location, thumbnail_file_id=p.thumbnail_file_id or thumb.get(p.id), current_revision=rev.get(p.id),
        area_count=area_counts.get(p.id, 0), updated_at=p.updated_at, created_at=p.created_at,
    ) for p in projects]


@router.get("", response_model=list[ProjectCard])
def list_projects(ctx: CtxDep, q: str | None = Query(None, max_length=200), status: str | None = None,
                  category: str | None = None, limit: int = Query(100, le=200)):
    stmt = select(Project).where(Project.company_id == ctx.company_id)
    if q:
        like = f"%{q}%"
        stmt = stmt.outerjoin(Client).where(or_(Project.name.ilike(like), Client.name.ilike(like), Project.location.ilike(like)))
    if status:
        stmt = stmt.where(Project.status == status)
    else:
        stmt = stmt.where(Project.status != "archived")
    if category:
        stmt = stmt.where(Project.category == category)
    projects = ctx.db.scalars(stmt.order_by(Project.updated_at.desc()).limit(limit)).unique().all()
    return project_cards(ctx, list(projects))


@router.post("", response_model=ProjectDetail, status_code=201)
def create_project(body: ProjectIn, ctx: Ctx = require("designer")):
    client_id = body.client_id
    if client_id:
        get_owned(ctx, Client, client_id)
    elif body.new_client:
        c = Client(company_id=ctx.company_id, **body.new_client.model_dump())
        ctx.db.add(c)
        ctx.db.flush()
        client_id = c.id
    p = Project(company_id=ctx.company_id, name=body.name.strip(), client_id=client_id, location=body.location,
                description=body.description, category=body.category, status=body.status, notes=body.notes,
                created_by=ctx.user.id)
    ctx.db.add(p)
    ctx.db.flush()
    for i, a in enumerate(body.areas):
        ctx.db.add(RenovationArea(company_id=ctx.company_id, project_id=p.id, name=a.name.strip(), description=a.description, sort_order=i))
    ctx.db.add(ProjectMember(company_id=ctx.company_id, project_id=p.id, user_id=ctx.user.id, role="lead"))
    activity.log(ctx, "project.created", "project", p.id, f"Created project {p.name}", project_id=p.id)
    ctx.db.commit()
    return get_project(p.id, ctx)


@router.get("/{project_id}", response_model=ProjectDetail)
def get_project(project_id: uuid.UUID, ctx: CtxDep):
    p = get_owned(ctx, Project, project_id)
    ctx.db.refresh(p)
    members = ctx.db.execute(
        select(User.id, User.full_name, User.email, ProjectMember.role).join(ProjectMember, ProjectMember.user_id == User.id)
        .where(ProjectMember.project_id == p.id)
    ).all()
    area_ids = [a.id for a in p.areas]
    counts = {
        "blueprints": ctx.db.scalar(select(func.count()).select_from(Blueprint).where(Blueprint.area_id.in_(area_ids))) or 0,
        "blueprint_revisions": ctx.db.scalar(select(func.count()).select_from(BlueprintRevision).join(Blueprint).where(Blueprint.area_id.in_(area_ids))) or 0,
        "models": ctx.db.scalar(select(func.count()).select_from(Model3D).where(Model3D.area_id.in_(area_ids))) or 0,
        "model_revisions": ctx.db.scalar(select(func.count()).select_from(ModelRevision).join(Model3D).where(Model3D.area_id.in_(area_ids))) or 0,
        "documents": ctx.db.scalar(select(func.count()).select_from(ProjectDocument).where(ProjectDocument.project_id == p.id)) or 0,
    }
    return ProjectDetail(
        id=p.id, name=p.name, client=ClientOut.model_validate(p.client) if p.client else None, location=p.location,
        description=p.description, category=p.category, status=p.status, notes=p.notes, created_at=p.created_at,
        updated_at=p.updated_at, areas=[AreaOut.model_validate(a) for a in p.areas],
        members=[MemberOut(user_id=m[0], full_name=m[1], email=m[2], role=m[3]) for m in members], counts=counts,
    )


@router.patch("/{project_id}", response_model=ProjectDetail)
def update_project(project_id: uuid.UUID, body: ProjectUpdate, ctx: Ctx = require("designer")):
    p = get_owned(ctx, Project, project_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("client_id"):
        get_owned(ctx, Client, data["client_id"])
    changed = [k for k, v in data.items() if getattr(p, k) != v]
    for k, v in data.items():
        setattr(p, k, v)
    if changed:
        summary = f"Changed status to {p.status.replace('_', ' ')}" if changed == ["status"] else f"Updated {', '.join(changed)}"
        activity.log(ctx, "project.updated", "project", p.id, summary, project_id=p.id)
    ctx.db.commit()
    return get_project(p.id, ctx)


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: uuid.UUID, ctx: Ctx = require("admin")):
    """Hard delete of DB rows; stored objects are kept for now (orphan cleanup job is a TODO)."""
    p = get_owned(ctx, Project, project_id)
    ctx.db.delete(p)
    ctx.db.commit()


# ---- renovation areas ----

@router.post("/{project_id}/areas", response_model=AreaOut, status_code=201)
def create_area(project_id: uuid.UUID, body: AreaIn, ctx: Ctx = require("designer")):
    p = get_owned(ctx, Project, project_id)
    n = ctx.db.scalar(select(func.coalesce(func.max(RenovationArea.sort_order), -1)).where(RenovationArea.project_id == p.id))
    a = RenovationArea(company_id=ctx.company_id, project_id=p.id, name=body.name.strip(), description=body.description, sort_order=n + 1)
    ctx.db.add(a)
    ctx.db.flush()
    activity.log(ctx, "area.created", "area", a.id, f"Added renovation area {a.name}", project_id=p.id)
    ctx.db.commit()
    return a


@router.patch("/{project_id}/areas/{area_id}", response_model=AreaOut)
def update_area(project_id: uuid.UUID, area_id: uuid.UUID, body: AreaIn, ctx: Ctx = require("designer")):
    a = get_owned(ctx, RenovationArea, area_id)
    if a.project_id != project_id:
        raise HTTPException(404, "RenovationArea not found")
    a.name, a.description = body.name.strip(), body.description
    ctx.db.commit()
    return a


@router.delete("/{project_id}/areas/{area_id}", status_code=204)
def delete_area(project_id: uuid.UUID, area_id: uuid.UUID, ctx: Ctx = require("admin")):
    a = get_owned(ctx, RenovationArea, area_id)
    if a.project_id != project_id:
        raise HTTPException(404, "RenovationArea not found")
    activity.log(ctx, "area.deleted", "area", None, f"Deleted renovation area {a.name}", project_id=project_id)
    ctx.db.delete(a)
    ctx.db.commit()


# ---- team ----

class ProjectMemberIn(BaseModel):
    user_id: uuid.UUID
    role: str = Field("designer", max_length=40)


@router.post("/{project_id}/members", response_model=MemberOut, status_code=201)
def add_project_member(project_id: uuid.UUID, body: ProjectMemberIn, ctx: Ctx = require("designer")):
    p = get_owned(ctx, Project, project_id)
    m = ctx.db.scalar(select(Membership).where(Membership.user_id == body.user_id, Membership.company_id == ctx.company_id))
    if not m:
        raise HTTPException(404, "User is not a member of this company")
    if ctx.db.scalar(select(ProjectMember.id).where(ProjectMember.project_id == p.id, ProjectMember.user_id == body.user_id)):
        raise HTTPException(409, "Already on this project")
    ctx.db.add(ProjectMember(company_id=ctx.company_id, project_id=p.id, user_id=body.user_id, role=body.role))
    ctx.db.commit()
    return MemberOut(user_id=m.user_id, full_name=m.user.full_name, email=m.user.email, role=body.role)


@router.delete("/{project_id}/members/{user_id}", status_code=204)
def remove_project_member(project_id: uuid.UUID, user_id: uuid.UUID, ctx: Ctx = require("designer")):
    get_owned(ctx, Project, project_id)
    pm = ctx.db.scalar(select(ProjectMember).where(ProjectMember.project_id == project_id, ProjectMember.user_id == user_id))
    if not pm:
        raise HTTPException(404, "Not on this project")
    ctx.db.delete(pm)
    ctx.db.commit()


# ---- documents & site photos ----

@router.get("/{project_id}/documents", response_model=list[DocumentOut])
def list_documents(project_id: uuid.UUID, ctx: CtxDep):
    get_owned(ctx, Project, project_id)
    return ctx.db.scalars(select(ProjectDocument).where(ProjectDocument.project_id == project_id).order_by(ProjectDocument.created_at.desc())).all()


@router.post("/{project_id}/documents", response_model=DocumentOut, status_code=201)
async def upload_document(project_id: uuid.UUID, file: UploadFile = File(...), title: str = Form("", max_length=300),
                          description: str | None = Form(None, max_length=5000),
                          doc_type: str = Form("document", pattern="^(document|site_photo)$"),
                          area_id: uuid.UUID | None = Form(None), ctx: Ctx = require("designer")):
    p = get_owned(ctx, Project, project_id)
    if area_id and get_owned(ctx, RenovationArea, area_id).project_id != p.id:
        raise HTTPException(404, "RenovationArea not found")
    data = await read_limited(file)
    sf = save_file(ctx, data, file.filename or "document", "photo" if doc_type == "site_photo" else "document", file.content_type)
    ctx.db.flush()
    d = ProjectDocument(company_id=ctx.company_id, project_id=p.id, area_id=area_id, file_id=sf.id,
                        title=title.strip() or (file.filename or "Untitled"), description=description, doc_type=doc_type)
    ctx.db.add(d)
    ctx.db.flush()
    activity.log(ctx, "document.uploaded", "document", d.id, f"Uploaded {d.title}", project_id=p.id)
    ctx.db.commit()
    ctx.db.refresh(d)
    return d


# ---- activity ----

def activity_rows(ctx: Ctx, project_id: uuid.UUID | None, limit: int) -> list[ActivityOut]:
    stmt = (select(ActivityEvent, User.full_name).outerjoin(User, User.id == ActivityEvent.actor_id)
            .where(ActivityEvent.company_id == ctx.company_id))
    if project_id:
        stmt = stmt.where(ActivityEvent.project_id == project_id)
    rows = ctx.db.execute(stmt.order_by(ActivityEvent.created_at.desc()).limit(limit)).all()
    out = []
    for ev, name in rows:
        o = ActivityOut.model_validate(ev)
        o.actor_name = name
        out.append(o)
    return out


@router.get("/{project_id}/activity", response_model=list[ActivityOut])
def project_activity(project_id: uuid.UUID, ctx: CtxDep, limit: int = Query(50, le=200)):
    get_owned(ctx, Project, project_id)
    return activity_rows(ctx, project_id, limit)


async def read_limited(file: UploadFile) -> bytes:
    limit = get_settings().max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"File exceeds {get_settings().max_upload_mb} MB limit")
    if not data:
        raise HTTPException(422, "File is empty")
    return data

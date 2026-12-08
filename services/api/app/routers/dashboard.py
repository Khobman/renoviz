from fastapi import APIRouter
from sqlalchemy import func, select

from app.core.deps import CtxDep
from app.models import Blueprint, BlueprintRevision, Model3D, ModelRevision, Project, RenovationArea

from app.routers.projects import activity_rows, project_cards

router = APIRouter(prefix="/dashboard", tags=["dashboard"])
ACTIVE = ("lead", "design", "client_review", "approved", "in_construction")


@router.get("")
def dashboard(ctx: CtxDep):
    cid = ctx.company_id
    total = ctx.db.scalar(select(func.count()).select_from(Project).where(Project.company_id == cid))
    active = ctx.db.scalar(select(func.count()).select_from(Project).where(Project.company_id == cid, Project.status.in_(ACTIVE)))
    recent = ctx.db.scalars(select(Project).where(Project.company_id == cid, Project.status != "archived")
                            .order_by(Project.updated_at.desc()).limit(6)).all()
    models = ctx.db.execute(
        select(ModelRevision.id, ModelRevision.version_number, ModelRevision.source, ModelRevision.created_at,
               Model3D.id, Model3D.name, RenovationArea.name, Project.id, Project.name)
        .join(Model3D, Model3D.id == ModelRevision.model_id).join(RenovationArea, RenovationArea.id == Model3D.area_id)
        .join(Project, Project.id == RenovationArea.project_id)
        .where(ModelRevision.company_id == cid).order_by(ModelRevision.created_at.desc()).limit(5)
    ).all()
    review_projects = ctx.db.scalars(select(Project).where(Project.company_id == cid, Project.status == "client_review")
                                     .order_by(Project.updated_at.desc()).limit(10)).all()
    review_revs = ctx.db.execute(
        select(BlueprintRevision.id, BlueprintRevision.version_number, Blueprint.name, Project.id, Project.name, RenovationArea.name)
        .join(Blueprint, Blueprint.id == BlueprintRevision.blueprint_id).join(RenovationArea, RenovationArea.id == Blueprint.area_id)
        .join(Project, Project.id == RenovationArea.project_id)
        .where(BlueprintRevision.company_id == cid, BlueprintRevision.status == "in_review").limit(10)
    ).all()
    pending = [{"type": "project", "project_id": p.id, "project_name": p.name, "label": "Awaiting client approval"} for p in review_projects]
    pending += [{"type": "blueprint_revision", "project_id": pid, "project_name": pname, "revision_id": rid,
                 "label": f"{area} · {bp} v{v} in review"} for rid, v, bp, pid, pname, area in review_revs]
    return {
        "stats": {"total_projects": total, "active_projects": active, "pending_approvals": len(pending),
                  "model_revisions": ctx.db.scalar(select(func.count()).select_from(ModelRevision).where(ModelRevision.company_id == cid))},
        "recent_projects": project_cards(ctx, list(recent)),
        "recent_models": [{"model_revision_id": r[0], "version_number": r[1], "source": r[2], "created_at": r[3], "model_id": r[4],
                           "model_name": r[5], "area_name": r[6], "project_id": r[7], "project_name": r[8]} for r in models],
        "pending_approvals": pending,
        "recent_activity": activity_rows(ctx, None, 12),
    }

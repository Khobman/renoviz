import uuid

from app.core.deps import Ctx
from app.models import ActivityEvent, Project


def log(ctx: Ctx, action: str, entity_type: str, entity_id: uuid.UUID | None, summary: str,
        project_id: uuid.UUID | None = None, **data) -> None:
    ctx.db.add(ActivityEvent(
        company_id=ctx.company_id, project_id=project_id, actor_id=ctx.user.id, action=action,
        entity_type=entity_type, entity_id=entity_id, summary=summary[:500], data=data,
    ))
    if project_id:
        # Touch the project so "recently modified" reflects nested changes.
        p = ctx.db.get(Project, project_id)
        if p:
            from sqlalchemy import func
            p.updated_at = func.now()

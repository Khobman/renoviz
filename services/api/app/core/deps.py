import uuid
from dataclasses import dataclass
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.security import decode_access_token
from app.models import Membership, User

ROLE_RANK = {"viewer": 0, "designer": 1, "admin": 2, "owner": 3}

DB = Annotated[Session, Depends(get_db)]


@dataclass
class Ctx:
    """Authenticated request context. company_id scopes every tenant query."""

    db: Session
    user: User
    company_id: uuid.UUID
    role: str

    def can(self, min_role: str) -> bool:
        return ROLE_RANK[self.role] >= ROLE_RANK[min_role]


def _token_from_request(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:]
    return request.cookies.get(get_settings().cookie_name)


def get_ctx(request: Request, db: DB) -> Ctx:
    token = _token_from_request(request)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = decode_access_token(token)
        user_id = uuid.UUID(payload["sub"])
        company_id = uuid.UUID(payload["cid"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")
    membership = db.scalar(select(Membership).where(Membership.user_id == user_id, Membership.company_id == company_id))
    if membership is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "No access to this company")
    return Ctx(db=db, user=membership.user, company_id=company_id, role=membership.role)


CtxDep = Annotated[Ctx, Depends(get_ctx)]


def require(min_role: str):
    def dep(ctx: CtxDep) -> Ctx:
        if not ctx.can(min_role):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Requires {min_role} role or higher")
        return ctx

    return Depends(dep)


def get_owned(ctx: Ctx, model, obj_id: uuid.UUID):
    """Fetch a tenant-owned row or 404. Never reveals rows from another company."""
    obj = ctx.db.get(model, obj_id)
    if obj is None or getattr(obj, "company_id", None) != ctx.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{model.__name__} not found")
    return obj

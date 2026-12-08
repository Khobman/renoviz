import re
import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select

from app.core.deps import CtxDep, require, Ctx
from app.core.security import hash_password
from app.models import Company, Membership, StoredFile, User
from app.schemas.common import CompanyOut

router = APIRouter(prefix="/company", tags=["company"])
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


class BrandingIn(BaseModel):
    primary_color: str | None = None
    accent_color: str | None = None
    tagline: str | None = Field(None, max_length=200)

    @field_validator("primary_color", "accent_color")
    @classmethod
    def _hex(cls, v):
        if v is not None and not HEX.match(v):
            raise ValueError("must be a hex colour like #a8865b")
        return v


class CompanyUpdate(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=200)
    website: str | None = Field(None, max_length=300)
    phone: str | None = Field(None, max_length=50)
    address: str | None = Field(None, max_length=500)
    branding: BrandingIn | None = None


class MemberOut(BaseModel):
    user_id: uuid.UUID
    email: str
    full_name: str
    role: str


class MemberIn(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=200)
    role: str = Field(pattern="^(admin|designer|viewer)$")
    temporary_password: str | None = Field(None, min_length=10, max_length=200)


class RoleIn(BaseModel):
    role: str = Field(pattern="^(admin|designer|viewer)$")


@router.get("", response_model=CompanyOut)
def get_company(ctx: CtxDep):
    return ctx.db.get(Company, ctx.company_id)


@router.patch("", response_model=CompanyOut)
def update_company(body: CompanyUpdate, ctx: Ctx = require("admin")):
    c = ctx.db.get(Company, ctx.company_id)
    data = body.model_dump(exclude_unset=True)
    branding = data.pop("branding", None)
    for k, v in data.items():
        setattr(c, k, v)
    if branding:
        c.branding = {**(c.branding or {}), **{k: v for k, v in branding.items() if v is not None}}
    ctx.db.commit()
    return c


@router.get("/members", response_model=list[MemberOut])
def list_members(ctx: CtxDep):
    ms = ctx.db.scalars(select(Membership).where(Membership.company_id == ctx.company_id).order_by(Membership.created_at)).all()
    return [MemberOut(user_id=m.user_id, email=m.user.email, full_name=m.user.full_name, role=m.role) for m in ms]


@router.post("/members", response_model=MemberOut, status_code=201)
def add_member(body: MemberIn, ctx: Ctx = require("admin")):
    """Adds a teammate. Email invitations are not implemented yet: a new user gets the
    temporary password the admin sets here and shares with them directly."""
    email = body.email.lower()
    user = ctx.db.scalar(select(User).where(func.lower(User.email) == email))
    if user is None:
        if not body.temporary_password:
            raise HTTPException(422, "New users need a temporary password (min 10 characters)")
        user = User(email=email, full_name=body.full_name, password_hash=hash_password(body.temporary_password))
        ctx.db.add(user)
        ctx.db.flush()
    elif ctx.db.scalar(select(Membership.id).where(Membership.user_id == user.id, Membership.company_id == ctx.company_id)):
        raise HTTPException(409, "This person is already a member")
    ctx.db.add(Membership(user_id=user.id, company_id=ctx.company_id, role=body.role))
    ctx.db.commit()
    return MemberOut(user_id=user.id, email=user.email, full_name=user.full_name, role=body.role)


def _membership(ctx: Ctx, user_id: uuid.UUID) -> Membership:
    m = ctx.db.scalar(select(Membership).where(Membership.user_id == user_id, Membership.company_id == ctx.company_id))
    if not m:
        raise HTTPException(404, "Member not found")
    if m.role == "owner":
        raise HTTPException(400, "The company owner's role cannot be changed here")
    return m


@router.patch("/members/{user_id}", response_model=MemberOut)
def change_role(user_id: uuid.UUID, body: RoleIn, ctx: Ctx = require("admin")):
    m = _membership(ctx, user_id)
    m.role = body.role
    ctx.db.commit()
    return MemberOut(user_id=m.user_id, email=m.user.email, full_name=m.user.full_name, role=m.role)


@router.delete("/members/{user_id}", status_code=204)
def remove_member(user_id: uuid.UUID, ctx: Ctx = require("admin")):
    m = _membership(ctx, user_id)
    ctx.db.delete(m)
    ctx.db.commit()


@router.get("/storage")
def storage_usage(ctx: CtxDep):
    rows = ctx.db.execute(
        select(StoredFile.kind, func.count(), func.coalesce(func.sum(StoredFile.size_bytes), 0))
        .where(StoredFile.company_id == ctx.company_id).group_by(StoredFile.kind)
    ).all()
    by_kind = {k: {"files": n, "bytes": int(b)} for k, n, b in rows}
    return {"total_bytes": sum(v["bytes"] for v in by_kind.values()), "by_kind": by_kind}

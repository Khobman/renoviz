import re
import uuid

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.deps import DB, CtxDep
from app.core.security import create_access_token, hash_password, verify_password
from app.models import Company, Membership, User
from app.schemas.common import CompanyOut, UserOut
from app.services.materials import ensure_builtin_library

router = APIRouter(prefix="/auth", tags=["auth"])


class SignupIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=200)
    full_name: str = Field(min_length=1, max_length=200)
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)
    company_id: uuid.UUID | None = None


class SessionOut(BaseModel):
    user: UserOut
    company: CompanyOut
    role: str
    companies: list[CompanyOut]


def _set_cookie(resp: Response, token: str) -> None:
    s = get_settings()
    resp.set_cookie(s.cookie_name, token, httponly=True, secure=s.cookie_secure, samesite="lax",
                    max_age=s.access_token_ttl_minutes * 60, path="/")


def _slugify(db, name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "company"
    slug, n = base, 1
    while db.scalar(select(Company.id).where(Company.slug == slug)):
        n += 1
        slug = f"{base}-{n}"
    return slug


def _session(db, user: User, company_id: uuid.UUID) -> SessionOut:
    memberships = db.scalars(select(Membership).where(Membership.user_id == user.id)).all()
    current = next(m for m in memberships if m.company_id == company_id)
    return SessionOut(user=UserOut.model_validate(user), company=CompanyOut.model_validate(current.company),
                      role=current.role, companies=[CompanyOut.model_validate(m.company) for m in memberships])


@router.post("/signup", response_model=SessionOut, status_code=201)
def signup(body: SignupIn, db: DB, response: Response):
    email = body.email.lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(409, "An account with this email already exists")
    company = Company(name=body.company_name.strip(), slug=_slugify(db, body.company_name),
                      branding={"primary_color": "#2b2a28", "accent_color": "#a8865b"})
    user = User(email=email, password_hash=hash_password(body.password), full_name=body.full_name.strip())
    db.add_all([company, user])
    db.flush()
    db.add(Membership(user_id=user.id, company_id=company.id, role="owner"))
    ensure_builtin_library(db)
    db.commit()
    _set_cookie(response, create_access_token(user.id, company.id))
    return _session(db, user, company.id)


@router.post("/login", response_model=SessionOut)
def login(body: LoginIn, db: DB, response: Response):
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    q = select(Membership).where(Membership.user_id == user.id)
    if body.company_id:
        q = q.where(Membership.company_id == body.company_id)
    membership = db.scalars(q.order_by(Membership.created_at)).first()
    if not membership:
        raise HTTPException(403, "This account is not a member of any company")
    _set_cookie(response, create_access_token(user.id, membership.company_id))
    return _session(db, user, membership.company_id)


@router.post("/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(get_settings().cookie_name, path="/")


@router.get("/me", response_model=SessionOut)
def me(ctx: CtxDep):
    return _session(ctx.db, ctx.user, ctx.company_id)

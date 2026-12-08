import uuid

from fastapi import APIRouter
from sqlalchemy import select

from app.core.deps import Ctx, CtxDep, get_owned, require
from app.models import Client
from app.schemas.common import ClientIn, ClientOut

router = APIRouter(prefix="/clients", tags=["clients"])


@router.get("", response_model=list[ClientOut])
def list_clients(ctx: CtxDep):
    return ctx.db.scalars(select(Client).where(Client.company_id == ctx.company_id).order_by(Client.name)).all()


@router.post("", response_model=ClientOut, status_code=201)
def create_client(body: ClientIn, ctx: Ctx = require("designer")):
    c = Client(company_id=ctx.company_id, **body.model_dump())
    ctx.db.add(c)
    ctx.db.commit()
    return c


@router.patch("/{client_id}", response_model=ClientOut)
def update_client(client_id: uuid.UUID, body: ClientIn, ctx: Ctx = require("designer")):
    c = get_owned(ctx, Client, client_id)
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    ctx.db.commit()
    return c

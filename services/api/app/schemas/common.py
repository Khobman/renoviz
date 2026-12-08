import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class FileOut(ORM):
    id: uuid.UUID
    original_filename: str
    content_type: str
    size_bytes: int
    kind: str
    created_at: datetime


class UserOut(ORM):
    id: uuid.UUID
    email: EmailStr
    full_name: str


class CompanyOut(ORM):
    id: uuid.UUID
    name: str
    slug: str
    branding: dict
    website: str | None
    phone: str | None
    address: str | None


class ClientIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    email: EmailStr | None = None
    phone: str | None = Field(None, max_length=50)
    address: str | None = Field(None, max_length=500)
    notes: str | None = Field(None, max_length=10000)


class ClientOut(ORM):
    id: uuid.UUID
    name: str
    email: str | None
    phone: str | None
    address: str | None
    notes: str | None
    created_at: datetime

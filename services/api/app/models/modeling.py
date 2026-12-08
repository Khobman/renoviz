import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import IdMixin, TenantMixin, TimestampMixin
from app.models.projects import StoredFile

# Where the geometry came from. Shown in the UI so a sample is never mistaken for a reconstruction.
MODEL_SOURCES = ("sample", "upload", "floorplan_editor", "reconstruction")


class Model3D(IdMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "models_3d"
    area_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("renovation_areas.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)

    revisions: Mapped[list["ModelRevision"]] = relationship(
        back_populates="model", order_by="ModelRevision.version_number.desc()"
    )


class ModelRevision(IdMixin, TenantMixin, TimestampMixin, Base):
    """An immutable 3D model version: the source of truth that renders/alternatives reference.

    floorplan: structured architectural data (walls/openings/rooms with provenance flags).
    scene: presentation-layer state (material assignments, lighting, furniture placements, cameras).
    The GLB file is derived geometry for the browser and Blender.
    """

    __tablename__ = "model_revisions"
    __table_args__ = (UniqueConstraint("model_id", "version_number"),)
    model_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("models_3d.id", ondelete="CASCADE"), index=True)
    version_number: Mapped[int] = mapped_column(Integer)
    blueprint_revision_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("blueprint_revisions.id", ondelete="SET NULL"), index=True
    )
    parent_revision_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("model_revisions.id"))
    file_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("stored_files.id"))
    source: Mapped[str] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(20), default="draft")
    description: Mapped[str | None] = mapped_column(Text)
    author_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    floorplan: Mapped[dict | None] = mapped_column(JSONB)
    scene: Mapped[dict] = mapped_column(JSONB, default=dict)
    stats: Mapped[dict] = mapped_column(JSONB, default=dict)  # triangle count, bounds, file size

    model: Mapped[Model3D] = relationship(back_populates="revisions")
    file: Mapped[StoredFile | None] = relationship(lazy="joined")


class DesignAlternative(IdMixin, TenantMixin, TimestampMixin, Base):
    """A non-destructive variation on a model revision (materials, furniture, lighting)."""

    __tablename__ = "design_alternatives"
    area_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("renovation_areas.id", ondelete="CASCADE"), index=True)
    base_model_revision_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("model_revisions.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    style: Mapped[str | None] = mapped_column(String(80))
    scene: Mapped[dict] = mapped_column(JSONB, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="draft")
    promoted_to_revision_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("model_revisions.id"))
    author_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))


class Material(IdMixin, TimestampMixin, Base):
    """company_id NULL = built-in library material available to every company."""

    __tablename__ = "materials"
    company_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(80))
    name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(40))
    # PBR parameters shared by Three.js and Blender: base_color, roughness, metalness, texture keys...
    params: Mapped[dict] = mapped_column(JSONB, default=dict)


class FurnitureAsset(IdMixin, TimestampMixin, Base):
    __tablename__ = "furniture_assets"
    company_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(80))
    name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(40))
    file_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("stored_files.id"))
    dimensions: Mapped[dict] = mapped_column(JSONB, default=dict)  # {w,d,h} metres
    params: Mapped[dict] = mapped_column(JSONB, default=dict)


class Render(IdMixin, TenantMixin, Base):
    __tablename__ = "renders"
    model_revision_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("model_revisions.id", ondelete="CASCADE"), index=True)
    alternative_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("design_alternatives.id", ondelete="SET NULL"))
    engine: Mapped[str] = mapped_column(String(20))  # browser | blender
    status: Mapped[str] = mapped_column(String(20), default="queued")  # queued | running | done | failed
    camera: Mapped[dict] = mapped_column(JSONB, default=dict)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    file_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("stored_files.id"))
    error: Mapped[str | None] = mapped_column(Text)
    author_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    label: Mapped[str | None] = mapped_column(String(200))
    settings: Mapped[dict] = mapped_column(JSONB, default=dict)  # quality, samples, mode
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    worker: Mapped[str | None] = mapped_column(String(100))

    file: Mapped[StoredFile | None] = relationship(lazy="joined")


class Presentation(IdMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "presentations"
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    token_hash: Mapped[str] = mapped_column(String(128), unique=True)  # only the hash of the share token is stored
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    permissions: Mapped[dict] = mapped_column(JSONB, default=dict)  # {walkthrough, comments, ai_assistant, revisions}
    content: Mapped[dict] = mapped_column(JSONB, default=dict)  # selected model revisions / alternatives / renders
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    view_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))


class Comment(IdMixin, TenantMixin, Base):
    __tablename__ = "comments"
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    presentation_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("presentations.id", ondelete="CASCADE"))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    author_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    author_name: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    anchor: Mapped[dict | None] = mapped_column(JSONB)  # optional 3D point / camera
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AIConversation(IdMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "ai_conversations"
    project_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    context: Mapped[str] = mapped_column(String(40), default="project")  # project | blueprint | studio | presentation
    title: Mapped[str | None] = mapped_column(String(200))


class AIMessage(IdMixin, TenantMixin, Base):
    __tablename__ = "ai_messages"
    conversation_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("ai_conversations.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(20))
    content: Mapped[list | dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

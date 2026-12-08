import uuid

from sqlalchemy import ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import IdMixin, TenantMixin, TimestampMixin
from app.models.projects import StoredFile

REVISION_STATUSES = ("draft", "in_review", "approved", "superseded", "rejected")


class Blueprint(IdMixin, TenantMixin, TimestampMixin, Base):
    """A logical drawing within a renovation area, e.g. "Main floor plan"."""

    __tablename__ = "blueprints"
    area_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("renovation_areas.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    drawing_type: Mapped[str] = mapped_column(String(40), default="floor_plan")  # floor_plan | elevation | section | detail | other

    revisions: Mapped[list["BlueprintRevision"]] = relationship(
        back_populates="blueprint", order_by="BlueprintRevision.version_number.desc()"
    )


class BlueprintRevision(IdMixin, TenantMixin, TimestampMixin, Base):
    """Immutable revision. New uploads, restores and duplicates always create a new row."""

    __tablename__ = "blueprint_revisions"
    __table_args__ = (UniqueConstraint("blueprint_id", "version_number"),)
    blueprint_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("blueprints.id", ondelete="CASCADE"), index=True)
    version_number: Mapped[int] = mapped_column(Integer)
    file_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("stored_files.id"))
    preview_file_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("stored_files.id"))
    parent_revision_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("blueprint_revisions.id"))
    origin: Mapped[str] = mapped_column(String(20), default="upload")  # upload | restore | duplicate
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="draft")
    author_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    page_count: Mapped[int | None] = mapped_column(Integer)
    preview_width: Mapped[int | None] = mapped_column(Integer)
    preview_height: Mapped[int | None] = mapped_column(Integer)
    # Processing info, e.g. {"preview": "ok"} or {"preview": "unsupported", "reason": "..."}
    processing: Mapped[dict] = mapped_column(JSONB, default=dict)

    blueprint: Mapped[Blueprint] = relationship(back_populates="revisions")
    file: Mapped[StoredFile] = relationship(foreign_keys=[file_id], lazy="joined")
    preview_file: Mapped[StoredFile | None] = relationship(foreign_keys=[preview_file_id], lazy="joined")

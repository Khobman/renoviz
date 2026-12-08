"""Structured floor plan: the editable architectural source of truth for a model revision.

Coordinates are metres in plan space (x right, y down, like the source drawing).
In 3D (glTF, Y-up) plan (x, y) maps to (x, elevation, y).

Every element carries `provenance` so the UI never presents a guess as a measurement:
  sample    - hand-authored demo data, not derived from any blueprint
  detected  - found by the computer-vision pipeline
  inferred  - filled in by AI or heuristics (e.g. assumed wall height)
  manual    - drawn or edited by a person
and `verified: true` once a person has confirmed it.
"""
from typing import Literal

from pydantic import BaseModel, Field, model_validator

Provenance = Literal["sample", "detected", "inferred", "manual"]
Point = tuple[float, float]


class Calibration(BaseModel):
    """How plan metres relate to the source blueprint image."""

    px_per_m: float = Field(gt=0)
    provenance: Provenance = "inferred"
    method: str = Field("", max_length=300)
    image_width: int | None = None
    image_height: int | None = None
    blueprint_revision_id: str | None = None
    preview_file_id: str | None = None


class Wall(BaseModel):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_]+$")
    start: Point
    end: Point
    thickness: float = Field(0.15, gt=0.01, le=1.5)
    height: float | None = Field(None, gt=0.5, le=12)
    provenance: Provenance = "manual"
    verified: bool = False
    confidence: float | None = Field(None, ge=0, le=1)

    @model_validator(mode="after")
    def _len(self):
        if (self.end[0] - self.start[0]) ** 2 + (self.end[1] - self.start[1]) ** 2 < 0.01 ** 2:
            raise ValueError(f"wall {self.id} has zero length")
        return self


class Opening(BaseModel):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_]+$")
    wall_id: str
    type: Literal["door", "window", "opening"]
    offset: float = Field(ge=0, description="distance from wall start to opening centre (m)")
    width: float = Field(gt=0.1, le=10)
    height: float = Field(gt=0.1, le=10)
    sill_height: float = Field(0.0, ge=0, le=5)
    provenance: Provenance = "manual"
    verified: bool = False
    confidence: float | None = Field(None, ge=0, le=1)


class Room(BaseModel):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_]+$")
    name: str = Field(max_length=100)
    polygon: list[Point] = Field(min_length=3, max_length=200)
    ceiling_height: float | None = Field(None, gt=1.5, le=12)
    provenance: Provenance = "manual"
    verified: bool = False


class FloorPlan(BaseModel):
    version: Literal[1] = 1
    units: Literal["m"] = "m"
    default_wall_height: float = Field(2.7, gt=1.5, le=12)
    default_wall_height_provenance: Provenance = "inferred"
    walls: list[Wall] = Field(max_length=2000)
    openings: list[Opening] = Field(default_factory=list, max_length=2000)
    rooms: list[Room] = Field(default_factory=list, max_length=500)
    calibration: Calibration | None = None

    @model_validator(mode="after")
    def _refs(self):
        walls = {w.id: w for w in self.walls}
        if len(walls) != len(self.walls):
            raise ValueError("duplicate wall ids")
        for o in self.openings:
            w = walls.get(o.wall_id)
            if not w:
                raise ValueError(f"opening {o.id} references unknown wall {o.wall_id}")
            length = ((w.end[0] - w.start[0]) ** 2 + (w.end[1] - w.start[1]) ** 2) ** 0.5
            if o.offset - o.width / 2 < -1e-6 or o.offset + o.width / 2 > length + 1e-6:
                raise ValueError(f"opening {o.id} does not fit on wall {w.id} (length {length:.2f} m)")
            if o.sill_height + o.height > (w.height or self.default_wall_height) + 1e-6:
                raise ValueError(f"opening {o.id} is taller than wall {w.id}")
        return self

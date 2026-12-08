import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, ValidationError

from app.core.deps import Ctx, CtxDep, get_owned, require
from app.core.storage import get_storage
from app.models import Blueprint, BlueprintRevision, Model3D, ModelRevision, RenovationArea
from app.routers.models3d import ModelOut, _model_out
from app.services import activity
from app.services.files import save_file
from app.services.geometry.builder import build_glb
from app.services.geometry.floorplan import FloorPlan
from app.services.vision.reconstruct import reconstruct_image, rooms_from_walls

router = APIRouter(tags=["reconstruction"])


class ReconstructIn(BaseModel):
    name: str | None = Field(None, max_length=200)


class ReconstructOut(BaseModel):
    model: ModelOut
    report: dict


@router.post("/blueprint-revisions/{revision_id}/reconstruct", response_model=ReconstructOut, status_code=201)
def reconstruct(revision_id: uuid.UUID, body: ReconstructIn | None = None, ctx: Ctx = require("designer")):
    """Runs the computer-vision pipeline on the revision's raster preview and saves the result as
    v1 of a new model, source="reconstruction", linked to this blueprint revision. Every element is
    flagged detected/unverified and the scale as inferred, for the user to correct."""
    rev = get_owned(ctx, BlueprintRevision, revision_id)
    if rev.preview_file is None:
        fmt = (rev.processing or {}).get("format", "this format")
        raise HTTPException(422, f"Automatic reconstruction needs a raster preview; {fmt.upper()} blueprints are not supported yet. Upload a PDF, PNG or JPG.")
    bp = ctx.db.get(Blueprint, rev.blueprint_id)
    area = ctx.db.get(RenovationArea, bp.area_id)
    try:
        result = reconstruct_image(get_storage().get(rev.preview_file.storage_key))
    except ValueError as e:
        raise HTTPException(422, str(e))
    report = result.pop("report")
    if not result["walls"]:
        raise HTTPException(422, "No walls were detected. The drawing may be too faint, too small, or not a floor plan.")
    result["calibration"].update(blueprint_revision_id=str(rev.id), preview_file_id=str(rev.preview_file_id))
    try:
        plan = FloorPlan.model_validate(result)
    except ValidationError as e:
        raise HTTPException(422, f"Detection produced an invalid plan: {e.errors()[0]['msg']}")
    glb, stats = build_glb(plan)
    m = Model3D(company_id=ctx.company_id, area_id=area.id, name=(body and body.name) or f"{bp.name} v{rev.version_number} (reconstructed)",
                description="Generated from a blueprint by automatic detection")
    ctx.db.add(m)
    ctx.db.flush()
    f = save_file(ctx, glb, "reconstruction.glb", "model", "model/gltf-binary")
    ctx.db.flush()
    mr = ModelRevision(company_id=ctx.company_id, model_id=m.id, version_number=1, file_id=f.id, source="reconstruction",
                       blueprint_revision_id=rev.id, description="Automatic detection, not yet verified", author_id=ctx.user.id,
                       floorplan=plan.model_dump(mode="json"), scene={}, stats={**stats, "reconstruction": report})
    ctx.db.add(mr)
    ctx.db.flush()
    activity.log(ctx, "model.reconstructed", "model_revision", mr.id,
                 f"Reconstructed {bp.name} v{rev.version_number}: {report['walls']} walls, {report['rooms']} rooms", project_id=area.project_id)
    ctx.db.commit()
    return ReconstructOut(model=_model_out(ctx, m), report=report)


class RoomsIn(BaseModel):
    floorplan: dict


@router.post("/floorplans/detect-rooms")
def detect_rooms(body: RoomsIn, ctx: CtxDep):
    """Stateless helper for the plan editor: recompute room polygons from the current walls."""
    try:
        FloorPlan.model_validate(body.floorplan)
    except ValidationError as e:
        raise HTTPException(422, f"Invalid floor plan: {e.errors()[0]['msg']}")
    return {"rooms": rooms_from_walls(body.floorplan)}

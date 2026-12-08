import cv2

from app.services.geometry.floorplan import FloorPlan
from app.services.geometry.sample import sample_plan
from app.services.vision.reconstruct import reconstruct_image, rooms_from_walls
from app.services.vision.render_plan import render_plan
from tests.test_phase1 import make_project, upload_bp


def _synthetic(ppm=60, ext=".png"):
    img, meta = render_plan(FloorPlan.model_validate(sample_plan()), ppm)
    return cv2.imencode(ext, img)[1].tobytes(), meta


def test_pipeline_recovers_sample_plan_across_scales():
    for ppm in (40, 60, 120):
        data, _ = _synthetic(ppm, ".jpg")
        r = reconstruct_image(data)
        assert r["report"]["walls"] == 6
        assert r["report"]["rooms"] == 3
        assert r["report"]["openings"]["window"] == 5
        assert r["report"]["openings"]["door"] >= 3
        # scale is inferred from door widths: within 10% of truth
        assert abs(r["calibration"]["px_per_m"] - ppm) / ppm < 0.1
        assert all(w["provenance"] == "detected" and not w["verified"] for w in r["walls"])
        FloorPlan.model_validate({k: v for k, v in r.items() if k != "report"})


def test_room_areas_close_to_truth():
    data, meta = _synthetic(60)
    r = reconstruct_image(data)
    k = r["calibration"]["px_per_m"] / 60  # undo scale error to compare geometry
    def area(poly):
        return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]))) / 2
    areas = sorted(area([(x * k, y * k) for x, y in room["polygon"]]) for room in r["rooms"])
    for got, want in zip(areas, sorted([42.0, 16.8, 11.2])):
        assert abs(got - want) / want < 0.08, (got, want)


def test_rooms_from_walls_keeps_names():
    plan = sample_plan()
    rooms = rooms_from_walls(plan)
    assert len(rooms) == 3
    assert {r["name"] for r in rooms} == {"Living / Kitchen", "Bedroom", "Bathroom"}


def test_reconstruct_endpoint_links_model_to_blueprint(client):
    p = make_project(client)
    area = p["areas"][0]["id"]
    data, _ = _synthetic(60)
    rev = upload_bp(client, area, data, "synthetic.png").json()["revisions"][0]
    r = client.post(f"/api/blueprint-revisions/{rev['id']}/reconstruct", json={})
    assert r.status_code == 201, r.text
    body = r.json()
    mr = body["model"]["revisions"][0]
    assert mr["source"] == "reconstruction" and mr["blueprint_revision_id"] == rev["id"]
    assert mr["floorplan"]["calibration"]["provenance"] == "inferred"
    assert body["report"]["walls"] == 6
    linked = client.get(f"/api/blueprint-revisions/{rev['id']}").json()["linked_models"]
    assert linked[0]["source"] == "reconstruction"
    # corrections: calibrate + verify -> new revision, regenerated geometry, v1 untouched
    plan = mr["floorplan"]
    plan["calibration"]["provenance"] = "manual"
    for w in plan["walls"]:
        w["verified"] = True
    v2 = client.post(f"/api/model-revisions/{mr['id']}/revisions", json={"floorplan": plan, "description": "Verified"}).json()
    assert v2["source"] == "reconstruction" and v2["blueprint_revision_id"] == rev["id"]
    assert all(w["verified"] for w in v2["floorplan"]["walls"])
    assert not client.get(f"/api/model-revisions/{mr['id']}").json()["floorplan"]["walls"][0]["verified"]
    rooms = client.post("/api/floorplans/detect-rooms", json={"floorplan": plan}).json()["rooms"]
    assert len(rooms) == 3


def test_reconstruct_rejects_svg(client):
    from tests.fixtures import SVG
    area = make_project(client)["areas"][0]["id"]
    rev = upload_bp(client, area, SVG, "p.svg").json()["revisions"][0]
    assert client.post(f"/api/blueprint-revisions/{rev['id']}/reconstruct", json={}).status_code == 422

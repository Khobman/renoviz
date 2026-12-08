from tests.test_phase1 import make_project, upload_bp


def test_sample_model_and_revisions(client):
    p = make_project(client)
    area = p["areas"][0]["id"]
    m = client.post(f"/api/areas/{area}/models/sample", json={}).json()
    v1 = m["revisions"][0]
    assert v1["source"] == "sample" and v1["blueprint_revision_id"] is None and v1["stats"]["triangles"] > 100
    glb = client.get(f"/api/files/{v1['file']['id']}").content
    assert glb[:4] == b"glTF"
    # samples cannot pretend to come from a blueprint
    bp = upload_bp(client, area).json()["revisions"][0]
    r = client.put(f"/api/model-revisions/{v1['id']}/blueprint-link", json={"blueprint_revision_id": bp["id"]})
    assert r.status_code == 422
    # scene-only edit -> new revision sharing the GLB
    v2 = client.post(f"/api/model-revisions/{v1['id']}/revisions",
                     json={"description": "Darker floor", "scene": {"materials": {"floor--r_living": "walnut_hardwood"}}}).json()
    assert v2["version_number"] == 2 and v2["file"]["id"] == v1["file"]["id"] and v2["parent_revision_id"] == v1["id"]
    # geometry edit -> regenerated GLB
    plan = v1["floorplan"]
    plan["default_wall_height"] = 3.0
    v3 = client.post(f"/api/model-revisions/{v2['id']}/revisions", json={"floorplan": plan}).json()
    assert v3["file"]["id"] != v1["file"]["id"] and v3["scene"]["materials"]["floor--r_living"] == "walnut_hardwood"
    assert abs(v3["stats"]["bounds"][1][1] - 3.04) < 0.01
    # parent untouched
    assert client.get(f"/api/model-revisions/{v1['id']}").json()["scene"] == {}
    # invalid plan rejected
    plan["openings"][0]["offset"] = 999
    assert client.post(f"/api/model-revisions/{v3['id']}/revisions", json={"floorplan": plan}).status_code == 422
    d = client.get("/api/dashboard").json()
    assert d["recent_models"][0]["version_number"] == 3


def test_upload_glb_linked_to_blueprint(client, other_client):
    p = make_project(client)
    area = p["areas"][0]["id"]
    bp = upload_bp(client, area).json()["revisions"][0]
    from app.services.geometry.builder import build_glb
    from app.services.geometry.floorplan import FloorPlan
    from app.services.geometry.sample import sample_plan
    glb, _ = build_glb(FloorPlan.model_validate(sample_plan()))
    r = client.post(f"/api/areas/{area}/models/upload", data={"name": "Kitchen v1", "blueprint_revision_id": bp["id"]},
                    files={"file": ("k.glb", glb, "model/gltf-binary")})
    assert r.status_code == 201, r.text
    rev = r.json()["revisions"][0]
    assert rev["blueprint_label"] == "Main floor plan v1"
    linked = client.get(f"/api/blueprint-revisions/{bp['id']}").json()["linked_models"]
    assert linked[0]["model_revision_id"] == rev["id"]
    assert client.post(f"/api/areas/{area}/models/upload", data={"name": "bad"}, files={"file": ("x.glb", b"nope", "x")}).status_code == 415
    assert other_client.get(f"/api/model-revisions/{rev['id']}").status_code == 404


def test_materials_library(client):
    mats = client.get("/api/materials").json()
    cats = {m["category"] for m in mats}
    assert {"hardwood", "marble", "granite", "quartz", "ceramic_tile", "concrete", "paint", "wallpaper", "wood_finish", "metal"} <= cats

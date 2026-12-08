import io

from PIL import Image

from app.core.config import get_settings
from tests.test_phase1 import make_project

CAM = {"position": [12, 9, 14], "target": [5, 1, 3.5], "fov": 50}


def _png(w=64, h=36):
    b = io.BytesIO()
    Image.new("RGB", (w, h), "#ccbbaa").save(b, "PNG")
    return b.getvalue()


def _model(client):
    p = make_project(client)
    m = client.post(f"/api/areas/{p['areas'][0]['id']}/models/sample", json={}).json()
    return p, m["revisions"][0]


def test_furniture_catalog(client):
    items = client.get("/api/furniture").json()
    cats = {i["category"] for i in items}
    assert {"sofas", "tables", "chairs", "beds", "cabinets", "kitchen", "appliances", "lighting", "bathroom", "decor"} <= cats
    sofa = next(i for i in items if i["key"] == "sofa_3")
    assert 2.0 < sofa["dimensions"]["w"] < 2.2 and sofa["dimensions"]["h"] > 0.7
    mats = {m["key"] for m in client.get("/api/materials").json()}
    assert all(m in mats for i in items for m in i["slots"].values())
    r = client.get("/api/furniture/sofa_3.glb")
    assert r.status_code == 200 and r.content[:4] == b"glTF"


def test_furniture_scene_saved_in_revision(client):
    _, rev = _model(client)
    scene = {"furniture": [{"id": "f1", "key": "sofa_3", "position": [3, 5], "rotation": 90, "materials": {"fabric": "fabric_sage"}}]}
    v2 = client.post(f"/api/model-revisions/{rev['id']}/revisions", json={"scene": scene, "description": "Furnished"}).json()
    assert v2["scene"]["furniture"][0]["key"] == "sofa_3"
    bad = {"furniture": [{"id": "f1", "key": "spaceship", "position": [0, 0], "rotation": 0}]}
    assert client.post(f"/api/model-revisions/{rev['id']}/revisions", json={"scene": bad}).status_code == 422


def test_browser_render_saved_with_revision(client):
    p, rev = _model(client)
    r = client.post(f"/api/model-revisions/{rev['id']}/renders/browser", data={"camera": '{"position":[1,2,3],"target":[0,0,0],"fov":50}', "width": 64, "height": 36, "label": "Living"},
                    files={"file": ("c.png", _png(), "image/png")})
    assert r.status_code == 201, r.text
    out = r.json()
    assert out["engine"] == "browser" and out["status"] == "done" and out["version_number"] == 1
    assert client.get(f"/api/projects/{p['id']}/renders").json()[0]["id"] == out["id"]
    assert client.post(f"/api/model-revisions/{rev['id']}/renders/browser", data={"camera": "{}", "width": 1, "height": 1},
                       files={"file": ("c.png", b"notpng", "image/png")}).status_code == 415


def test_blender_job_protocol(client, other_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "render_worker_token", "secret-token")
    _, rev = _model(client)
    job = client.post(f"/api/model-revisions/{rev['id']}/renders", json={"camera": CAM, "resolution": "720p", "quality": "draft"}).json()
    assert job["status"] == "queued" and job["width"] == 1280 and job["settings"]["samples"] == 32
    assert other_client.get(f"/api/renders/{job['id']}").status_code == 404
    # worker auth
    assert client.post("/api/internal/render-jobs/claim").status_code == 401
    assert client.post("/api/internal/render-jobs/claim", headers={"X-Worker-Token": "wrong"}).status_code == 401
    h = {"X-Worker-Token": "secret-token"}
    payload = client.post("/api/internal/render-jobs/claim", headers=h).json()
    assert payload["render_id"] == job["id"] and "oak_hardwood" in payload["materials"]
    assert client.get(payload["model_file"], headers=h).content[:4] == b"glTF"
    assert client.post("/api/internal/render-jobs/claim", headers=h).status_code == 204  # nothing else queued
    assert client.get(f"/api/renders/{job['id']}").json()["status"] == "running"
    r = client.post(f"/api/internal/render-jobs/{job['id']}/complete", headers=h, files={"file": ("r.png", _png(), "image/png")})
    assert r.status_code == 200, r.text
    done = client.get(f"/api/renders/{job['id']}").json()
    assert done["status"] == "done" and done["file"]
    assert client.get(f"/api/files/{done['file']['id']}").content[:4] == b"\x89PNG"
    # failure path
    j2 = client.post(f"/api/model-revisions/{rev['id']}/renders", json={"camera": CAM}).json()
    client.post("/api/internal/render-jobs/claim", headers=h)
    client.post(f"/api/internal/render-jobs/{j2['id']}/fail", headers=h, json={"error": "boom"})
    assert client.get(f"/api/renders/{j2['id']}").json()["error"] == "boom"


def test_worker_disabled_without_token(client):
    assert client.post("/api/internal/render-jobs/claim", headers={"X-Worker-Token": ""}).status_code == 401

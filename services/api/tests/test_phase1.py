from tests.fixtures import SVG, plan_pdf, plan_png


def make_project(client, **kw):
    body = {"name": "Smith Residence", "new_client": {"name": "Jane Smith", "email": "jane@example.com"},
            "location": "12 Elm St", "category": "whole_home",
            "areas": [{"name": "Kitchen Renovation"}, {"name": "Basement Renovation"}], **kw}
    r = client.post("/api/projects", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def upload_bp(client, area_id, data=None, name="plan.png", **form):
    return client.post(f"/api/areas/{area_id}/blueprints", data={"name": "Main floor plan", **form},
                       files={"file": (name, plan_png() if data is None else data, "application/octet-stream")})


def test_auth_flow(client):
    me = client.get("/api/auth/me").json()
    assert me["role"] == "owner" and me["company"]["name"] == "Acme Renovations"
    client.post("/api/auth/logout")
    client.cookies.clear()
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/login", json={"email": "owner@acme-reno.com", "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "OWNER@acme-reno.com", "password": "correct-horse-battery"}).status_code == 200
    assert client.get("/api/auth/me").status_code == 200


def test_signup_validation(client):
    r = client.post("/api/auth/signup", json={"company_name": "X", "full_name": "a", "email": "bad", "password": "short"})
    assert r.status_code == 422
    r = client.post("/api/auth/signup", json={"company_name": "Dup", "full_name": "a", "email": "owner@acme-reno.com", "password": "longenough1"})
    assert r.status_code == 409


def test_project_with_areas_and_dashboard(client):
    p = make_project(client)
    assert [a["name"] for a in p["areas"]] == ["Kitchen Renovation", "Basement Renovation"]
    assert p["client"]["name"] == "Jane Smith"
    r = client.patch(f"/api/projects/{p['id']}", json={"status": "client_review"})
    assert r.json()["status"] == "client_review"
    d = client.get("/api/dashboard").json()
    assert d["stats"]["total_projects"] == 1 and d["stats"]["pending_approvals"] == 1
    assert d["recent_projects"][0]["client_name"] == "Jane Smith"
    assert any("status" in a["summary"].lower() for a in d["recent_activity"])
    assert client.post(f"/api/projects/{p['id']}/areas", json={"name": "Main Floor"}).status_code == 201
    assert client.get("/api/projects", params={"q": "jane"}).json()[0]["area_count"] == 3


def test_blueprint_revisions_never_overwrite(client):
    p = make_project(client)
    area = p["areas"][0]["id"]
    r = upload_bp(client, area)
    assert r.status_code == 201, r.text
    bp = r.json()
    v1 = bp["revisions"][0]
    assert v1["version_number"] == 1 and v1["preview_file"] and v1["processing"]["format"] == "png"
    # preview + original are downloadable
    assert client.get(f"/api/files/{v1['file']['id']}").content == plan_png()
    assert client.get(f"/api/files/{v1['preview_file']['id']}").headers["content-type"] == "image/webp"

    v2 = client.post(f"/api/blueprints/{bp['id']}/revisions", data={"description": "Moved wall"},
                     files={"file": ("plan2.png", plan_png(1), "image/png")}).json()
    assert v2["version_number"] == 2 and v2["parent_revision_id"] == v1["id"]
    v3 = client.post(f"/api/blueprint-revisions/{v1['id']}/restore").json()
    assert v3["version_number"] == 3 and v3["origin"] == "restore" and v3["file"]["id"] == v1["file"]["id"]
    v4 = client.post(f"/api/blueprint-revisions/{v2['id']}/duplicate").json()
    assert v4["version_number"] == 4 and v4["parent_revision_id"] == v2["id"]
    full = client.get(f"/api/blueprints/{bp['id']}").json()
    assert [r["version_number"] for r in full["revisions"]] == [4, 3, 2, 1]
    # v1 untouched
    again = client.get(f"/api/blueprint-revisions/{v1['id']}").json()
    assert again["file"]["id"] == v1["file"]["id"] and again["description"] == "Original blueprint"
    # approval supersedes the previously approved revision
    client.patch(f"/api/blueprint-revisions/{v1['id']}", json={"status": "approved"})
    client.patch(f"/api/blueprint-revisions/{v2['id']}", json={"status": "approved"})
    assert client.get(f"/api/blueprint-revisions/{v1['id']}").json()["status"] == "superseded"
    card = client.get("/api/projects").json()[0]
    assert card["thumbnail_file_id"] and "v4" in card["current_revision"]


def test_blueprint_formats(client):
    area = make_project(client)["areas"][0]["id"]
    pdf = upload_bp(client, area, plan_pdf(), "plan.pdf").json()["revisions"][0]
    assert pdf["processing"]["format"] == "pdf" and pdf["page_count"] == 1 and pdf["preview_file"]
    svg = upload_bp(client, area, SVG, "plan.svg").json()["revisions"][0]
    assert svg["processing"]["preview"] == "native_svg"
    r = client.get(f"/api/files/{svg['file']['id']}")
    assert "sandbox" in r.headers["content-security-policy"]
    assert upload_bp(client, area, b"AC1032" + b"\0" * 100, "plan.dwg").status_code == 415
    assert upload_bp(client, area, b"hello world", "plan.png").status_code == 415
    assert upload_bp(client, area, b"", "plan.png").status_code == 422


def test_tenant_isolation(client, other_client):
    p = make_project(client)
    area = p["areas"][0]["id"]
    rev = upload_bp(client, area).json()["revisions"][0]
    assert other_client.get(f"/api/projects/{p['id']}").status_code == 404
    assert other_client.get(f"/api/files/{rev['file']['id']}").status_code == 404
    assert other_client.get(f"/api/blueprint-revisions/{rev['id']}").status_code == 404
    assert upload_bp(other_client, area).status_code == 404
    assert other_client.get("/api/projects").json() == []
    assert other_client.get("/api/dashboard").json()["stats"]["total_projects"] == 0


def test_roles(client):
    r = client.post("/api/company/members", json={"email": "v@acme-reno.com", "full_name": "Viewer", "role": "viewer", "temporary_password": "viewer-pass-123"})
    assert r.status_code == 201
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as viewer:
        assert viewer.post("/api/auth/login", json={"email": "v@acme-reno.com", "password": "viewer-pass-123"}).status_code == 200
        assert viewer.get("/api/projects").status_code == 200
        assert viewer.post("/api/projects", json={"name": "Nope"}).status_code == 403
        assert viewer.patch("/api/company", json={"name": "Hacked"}).status_code == 403


def test_documents_and_storage(client):
    p = make_project(client)
    r = client.post(f"/api/projects/{p['id']}/documents", data={"title": "Site photo", "doc_type": "site_photo"},
                    files={"file": ("kitchen.png", plan_png(), "image/png")})
    assert r.status_code == 201, r.text
    assert client.get(f"/api/projects/{p['id']}/documents").json()[0]["doc_type"] == "site_photo"
    assert client.get("/api/company/storage").json()["total_bytes"] > 0

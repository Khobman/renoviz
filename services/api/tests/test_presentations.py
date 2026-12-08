import io
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from tests.test_renders import _model, _png


def _photo(client, project_id):
    b = io.BytesIO()
    Image.new("RGB", (80, 60), "#887766").save(b, "JPEG")
    r = client.post(f"/api/projects/{project_id}/documents", data={"title": "Kitchen today", "doc_type": "site_photo"},
                    files={"file": ("k.jpg", b.getvalue(), "image/jpeg")})
    assert r.status_code == 201, r.text
    return r.json()


def _setup(client):
    p, rev = _model(client)
    scene = {"furniture": [{"id": "f1", "key": "sofa_3", "position": [3, 5], "rotation": 0}]}
    rev = client.post(f"/api/model-revisions/{rev['id']}/revisions", json={"scene": scene, "description": "Furnished"}).json()
    render = client.post(f"/api/model-revisions/{rev['id']}/renders/browser", data={"camera": '{"position":[1,2,3],"target":[0,0,0],"fov":50}', "width": 64, "height": 36, "label": "Kitchen"},
                         files={"file": ("c.png", _png(), "image/png")}).json()
    photo = _photo(client, p["id"])
    return p, rev, render, photo


def _create(client, p, rev, render, photo, **kw):
    body = {"title": "Kitchen options", "content": {"message": "Hi Jane", "model_revision_ids": [rev["id"]], "render_ids": [render["id"]],
                                                    "comparisons": [{"photo_document_id": photo["id"], "render_id": render["id"]}]}, **kw}
    r = client.post(f"/api/projects/{p['id']}/presentations", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_public_link_shows_only_selected_content(client):
    p, rev, render, photo = _setup(client)
    pres = _create(client, p, rev, render, photo)
    token = pres["share_token"]
    assert token and len(token) >= 30
    # the token is not stored or returned again
    assert all(x["share_token"] is None for x in client.get(f"/api/projects/{p['id']}/presentations").json())

    with TestClient(app) as anon:  # no session cookie
        d = anon.get(f"/api/public/p/{token}").json()
        assert d["title"] == "Kitchen options" and d["message"] == "Hi Jane" and d["company"]["name"]
        assert [r["label"] for r in d["renders"]] == ["Kitchen"]
        assert d["comparisons"][0]["before"]["title"] == "Kitchen today"
        assert d["models"][0]["source"] == "sample" and d["models"][0]["scene"]["furniture"][0]["key"] == "sofa_3"
        assert {f["key"] for f in d["furniture"]} == {"sofa_3"} and any(m["key"] == "oak_hardwood" for m in d["materials"])
        # referenced files are served, anything else is not
        assert anon.get(d["renders"][0]["url"]).content[:4] == b"\x89PNG"
        assert anon.get(d["models"][0]["file_url"]).content[:4] == b"glTF"
        assert anon.get(d["comparisons"][0]["before"]["url"]).status_code == 200
        other_file = client.post(f"/api/projects/{p['id']}/documents", data={"title": "contract"},
                                 files={"file": ("c.pdf", b"%PDF-1.4 x", "application/pdf")}).json()["file"]["id"]
        assert anon.get(f"/api/public/p/{token}/files/{other_file}").status_code == 404
        assert anon.get(f"/api/files/{other_file}").status_code == 401
        assert anon.get("/api/public/p/" + "x" * 32).status_code == 404

    assert client.get(f"/api/projects/{p['id']}/presentations").json()[0]["view_count"] == 1


def test_comments_decision_and_revoke(client):
    p, rev, render, photo = _setup(client)
    pres = _create(client, p, rev, render, photo)
    token = pres["share_token"]
    with TestClient(app) as anon:
        r = anon.post(f"/api/public/p/{token}/comments", json={"name": "Jane", "body": "Love the island", "entity_type": "render", "entity_id": render["id"],
                                                               "anchor": {"position": [1, 2, 3], "evil": "<script>"}})
        assert r.status_code == 201 and r.json()["from_client"] and r.json()["anchor"] == {"position": [1.0, 2.0, 3.0]}
        d = anon.post(f"/api/public/p/{token}/decision", json={"name": "Jane", "decision": "changes_requested", "note": "Darker floor please"}).json()
        assert d["decision"] == "changes_requested"
        assert anon.post(f"/api/public/p/{token}/decision", json={"name": "Jane", "decision": "maybe"}).status_code == 422
    # company sees feedback + activity
    listed = client.get(f"/api/projects/{p['id']}/presentations").json()[0]
    assert listed["comment_count"] == 1 and listed["decision"]["note"] == "Darker floor please"
    comments = client.get(f"/api/presentations/{pres['id']}/comments").json()
    assert [c["entity_type"] for c in comments] == ["render", "decision"]
    assert client.post(f"/api/presentations/{pres['id']}/comments", json={"body": "Will do!"}).json()["from_client"] is False
    acts = [a["action"] for a in client.get(f"/api/projects/{p['id']}/activity").json()]
    assert "presentation.comment" in acts and "presentation.changes_requested" in acts

    # comments can be switched off
    client.patch(f"/api/presentations/{pres['id']}", json={"permissions": {"walkthrough": False, "comments": False, "decision": True}})
    with TestClient(app) as anon:
        d = anon.get(f"/api/public/p/{token}").json()
        assert d["models"] == [] and d["comments"] == []
        assert anon.post(f"/api/public/p/{token}/comments", json={"name": "J", "body": "x"}).status_code == 403
    # revoke, re-enable, expiry, regenerate
    client.patch(f"/api/presentations/{pres['id']}", json={"is_active": False})
    with TestClient(app) as anon:
        assert anon.get(f"/api/public/p/{token}").status_code == 404
    client.patch(f"/api/presentations/{pres['id']}", json={"is_active": True, "expires_at": (datetime.now(UTC) - timedelta(minutes=1)).isoformat()})
    with TestClient(app) as anon:
        assert anon.get(f"/api/public/p/{token}").status_code == 410
    client.patch(f"/api/presentations/{pres['id']}", json={"clear_expiry": True})
    new = client.post(f"/api/presentations/{pres['id']}/regenerate-link").json()["share_token"]
    with TestClient(app) as anon:
        assert anon.get(f"/api/public/p/{token}").status_code == 404
        assert anon.get(f"/api/public/p/{new}").status_code == 200


def test_cannot_share_other_companies_or_projects_content(client, other_client):
    p, rev, render, photo = _setup(client)
    p2 = client.post("/api/projects", json={"name": "Other job", "areas": [{"name": "Bath"}]}).json()
    r = client.post(f"/api/projects/{p2['id']}/presentations", json={"title": "x", "content": {"render_ids": [render["id"]]}})
    assert r.status_code == 422  # render belongs to a different project
    r = other_client.post("/api/projects", json={"name": "Rival", "areas": [{"name": "A"}]}).json()
    assert other_client.post(f"/api/projects/{r['id']}/presentations", json={"title": "x", "content": {"model_revision_ids": [rev["id"]]}}).status_code == 422
    pres = _create(client, p, rev, render, photo)
    assert other_client.get(f"/api/presentations/{pres['id']}/comments").status_code == 404
    assert other_client.patch(f"/api/presentations/{pres['id']}", json={"is_active": False}).status_code == 404


def test_public_posts_are_rate_limited(client):
    p, rev, render, photo = _setup(client)
    token = _create(client, p, rev, render, photo)["share_token"]
    with TestClient(app) as anon:
        codes = [anon.post(f"/api/public/p/{token}/comments", json={"name": "Spam", "body": f"msg {i}"}).status_code for i in range(12)]
    assert codes[:10] == [201] * 10 and codes[10:] == [429, 429]

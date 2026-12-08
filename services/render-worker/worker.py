"""Render worker: polls the API for queued Blender jobs, renders them with Cycles, uploads the PNG.

    RENOVIZ_API=http://127.0.0.1:8000 RENDER_WORKER_TOKEN=... python worker.py [--once]

Runs anywhere with network access to the API (a GPU box in production: set RENDER_DEVICE=GPU).
Only the standard library and `bpy` are needed.
"""
import json
import os
import socket
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.request
import uuid

API = os.environ.get("RENOVIZ_API", "http://127.0.0.1:8000").rstrip("/")
TOKEN = os.environ.get("RENDER_WORKER_TOKEN", "")
NAME = os.environ.get("WORKER_NAME", socket.gethostname())


def _req(method, path, body=None, headers=None):
    h = {"X-Worker-Token": TOKEN, "X-Worker-Name": NAME, **(headers or {})}
    req = urllib.request.Request(API + path, data=body, method=method, headers=h)
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.status, r.read()


def _download(path, dest):
    _, data = _req("GET", path)
    with open(dest, "wb") as f:
        f.write(data)
    return dest


def _upload(path, png_path):
    boundary = uuid.uuid4().hex
    with open(png_path, "rb") as f:
        png = f.read()
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"render.png\"\r\nContent-Type: image/png\r\n\r\n").encode() + png + f"\r\n--{boundary}--\r\n".encode()
    return _req("POST", path, body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})


def run_one() -> bool:
    status, data = _req("POST", "/api/internal/render-jobs/claim")
    if status == 204:
        return False
    job = json.loads(data)
    rid = job["render_id"]
    print(f"[worker] job {rid}: {job['width']}x{job['height']}, {job['settings'].get('samples')} samples", flush=True)
    t0 = time.time()
    try:
        from blender_scene import build_and_render  # imported lazily: bpy is heavy

        with tempfile.TemporaryDirectory() as tmp:
            files = {"model": _download(job["model_file"], os.path.join(tmp, "model.glb")), "furniture": {}}
            for key, info in job["furniture"].items():
                files["furniture"][key] = _download(info["url"], os.path.join(tmp, f"{key}.glb"))
            out = build_and_render(job, files, os.path.join(tmp, "render.png"))
            _upload(f"/api/internal/render-jobs/{rid}/complete", out)
        print(f"[worker] job {rid} done in {time.time() - t0:.1f}s", flush=True)
    except Exception as e:  # noqa: BLE001 - report every failure back to the job
        traceback.print_exc()
        msg = json.dumps({"error": f"{type(e).__name__}: {e}"[:3900]}).encode()
        try:
            _req("POST", f"/api/internal/render-jobs/{rid}/fail", msg, {"Content-Type": "application/json"})
        except urllib.error.URLError:
            pass
    return True


def main():
    if not TOKEN:
        sys.exit("RENDER_WORKER_TOKEN is not set")
    once = "--once" in sys.argv
    while True:
        try:
            worked = run_one()
        except urllib.error.URLError as e:
            print(f"[worker] API unreachable: {e}", flush=True)
            worked = False
        if once:
            return
        if not worked:
            time.sleep(3)


if __name__ == "__main__":
    main()

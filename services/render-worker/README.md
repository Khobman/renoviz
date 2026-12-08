# Render worker (Blender / Cycles)

Turns queued render jobs into photoreal images using the same GLB, scene JSON and material library
as the browser studio.

```bash
python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt   # bpy wheel needs Python 3.13
RENOVIZ_API=http://127.0.0.1:8000 RENDER_WORKER_TOKEN=<same as API> .venv/bin/python worker.py
```

`RENDER_DEVICE=GPU` uses the GPU on a machine that has one; the default is CPU, which is slow
for "final" quality (512 samples). Run several workers to render in parallel; jobs are claimed with
`SELECT … FOR UPDATE SKIP LOCKED`, and a job stuck "running" for 30 minutes is re-queued.

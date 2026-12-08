# Render worker (Blender / Cycles)

Turns queued render jobs into photoreal images using the same GLB, scene JSON and material library
as the browser studio.

```bash
python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt   # bpy wheel needs Python 3.13
RENOVIZ_API=https://your-api.example.com RENDER_WORKER_TOKEN=<same as API> .venv/bin/python worker.py
```

## Running it for free

The worker only makes outgoing HTTPS requests to the API, so it can run on any computer you already
own (an office PC or a home desktop), even behind a home router. No GPU server is needed:

* Rendering is CPU by default, with adaptive sampling and the OpenImageDenoise AI denoiser (bundled
  with Blender), so modest sample counts look clean: draft 32, standard 96, final 256 samples.
* Measured on a 4-core cloud CPU at 1280×720: draft 12 to 95 s depending on the view. Expect standard
  at 1080p to take a few minutes and final/4K considerably longer on a typical desktop.
* Jobs simply wait in the queue while the worker is off and are picked up when it starts.
* If the computer has an NVIDIA/AMD/Apple GPU, `RENDER_DEVICE=GPU` uses it.

Run several workers to render in parallel; jobs are claimed with `SELECT … FOR UPDATE SKIP LOCKED`,
and a job stuck "running" for 30 minutes is re-queued.

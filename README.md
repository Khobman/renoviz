# Renoviz: renovation visualization studio

Turn renovation blueprints into interactive 3D experiences clients can explore.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model and service layout, and
[docs/STATUS.md](docs/STATUS.md) for exactly what works today and what does not.

## Run locally

Requirements: Python 3.12+, Node 20+, PostgreSQL 16 (or `docker compose up -d db`).

```bash
cp .env.example services/api/.env        # then edit JWT_SECRET etc.
echo "API_URL=http://127.0.0.1:8000" > apps/web/.env.local
make setup        # venv + npm install
make migrate      # create tables
make api          # FastAPI on :8000  (docs at http://localhost:8000/api/docs)
make web          # Next.js on :3000
```

Photoreal renders need a render worker (Blender as a Python module, ~400 MB download, Python 3.13).
Set the same long random `RENDER_WORKER_TOKEN` for the API and the worker, then `make worker`.
Without a worker, photoreal jobs simply wait in the queue; quick previews still work.
See [services/render-worker/README.md](services/render-worker/README.md).

Open http://localhost:3000, create a company account, create a project, upload a blueprint,
then add a model in a renovation area and open it in the 3D Studio.

## Tests

```bash
make test                 # API tests (pytest, needs a renoviz_test database) + typecheck + lint
node e2e/smoke.mjs        # full browser flow, see e2e/README.md
node e2e/phase3.mjs       # blueprint → 3D reconstruction flow
node e2e/phase4.mjs       # furniture, previews, Blender render (runs the worker once), before/after
node e2e/phase6.mjs       # client presentation: create link, client view/comment/decision, revoke
```

The API tests expect `postgresql+psycopg://postgres@localhost:5432/renoviz_test`
(override with `TEST_DATABASE_URL`).

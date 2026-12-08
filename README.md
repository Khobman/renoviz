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

Open http://localhost:3000, create a company account, create a project, upload a blueprint,
then add a model in a renovation area and open it in the 3D Studio.

## Tests

```bash
make test                 # API tests (pytest, needs a renoviz_test database) + typecheck + lint
node e2e/smoke.mjs        # full browser flow, see e2e/README.md
```

The API tests expect `postgresql+psycopg://postgres@localhost:5432/renoviz_test`
(override with `TEST_DATABASE_URL`).

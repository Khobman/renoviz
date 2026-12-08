.PHONY: setup db migrate api web test e2e

setup:
	cd services/api && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
	cd apps/web && npm install

db:
	docker compose up -d db

migrate:
	cd services/api && .venv/bin/alembic upgrade head

api:
	cd services/api && .venv/bin/uvicorn app.main:app --reload --port 8000

web:
	cd apps/web && npm run dev

test:
	cd services/api && .venv/bin/python -m pytest -q
	cd apps/web && npx tsc --noEmit && npx eslint src

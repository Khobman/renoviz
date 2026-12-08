.PHONY: worker setup db migrate api web test e2e

setup:
	cd services/api && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
	cd apps/web && npm install
	cd services/render-worker && python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt

db:
	docker compose up -d db

migrate:
	cd services/api && .venv/bin/alembic upgrade head

api:
	cd services/api && .venv/bin/uvicorn app.main:app --reload --port 8000

web:
	cd apps/web && npm run dev

worker:
	cd services/render-worker && RENOVIZ_API=http://127.0.0.1:8000 .venv/bin/python worker.py

test:
	cd services/api && .venv/bin/python -m pytest -q
	cd apps/web && npx tsc --noEmit && npx eslint src

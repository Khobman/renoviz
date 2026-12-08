from fastapi import FastAPI

from app.routers import auth, blueprints, clients, company, dashboard, files, models3d, presentations, projects, reconstruction, renders

from contextlib import asynccontextmanager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Keep the built-in material library in sync for existing companies.
    from app.core.db import SessionLocal
    from app.services.materials import ensure_builtin_library
    with SessionLocal() as db:
        ensure_builtin_library(db)
        db.commit()
    yield


app = FastAPI(title="Renoviz API", version="0.2.0", docs_url="/api/docs", openapi_url="/api/openapi.json", lifespan=lifespan)

for r in (auth, company, clients, projects, blueprints, models3d, reconstruction, renders, presentations, files, dashboard):
    app.include_router(r.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"ok": True}

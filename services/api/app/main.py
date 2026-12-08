from fastapi import FastAPI

from app.routers import auth, blueprints, clients, company, dashboard, files, models3d, projects, reconstruction

app = FastAPI(title="Renoviz API", version="0.1.0", docs_url="/api/docs", openapi_url="/api/openapi.json")

for r in (auth, company, clients, projects, blueprints, models3d, reconstruction, files, dashboard):
    app.include_router(r.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"ok": True}

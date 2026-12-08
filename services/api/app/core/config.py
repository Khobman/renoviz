from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: str = "development"
    database_url: str = "postgresql+psycopg://postgres@localhost:5432/renoviz"

    # Auth
    jwt_secret: str = "dev-only-insecure-secret-change-me-in-env"
    jwt_algorithm: str = "HS256"
    access_token_ttl_minutes: int = 60 * 12
    cookie_name: str = "renoviz_session"
    cookie_secure: bool = False

    # Storage: "local" now; "s3" (Supabase Storage / R2 / MinIO) is the planned production backend.
    storage_backend: str = "local"
    storage_local_root: Path = Path("./storage")

    max_upload_mb: int = 100

    # Shared secret for render workers (Blender) calling /api/internal/*. Empty = workers disabled.
    render_worker_token: str | None = None

    # Anthropic (Phase 5). Never hard-code; read from env only.
    anthropic_api_key: str | None = None


@lru_cache
def get_settings() -> Settings:
    return Settings()

"""Object storage abstraction.

Large binary files (blueprints, GLB models, renders, photos) live in object storage;
PostgreSQL only stores metadata + the storage key. The local backend is used in
development; an S3-compatible backend (Supabase Storage, Cloudflare R2, MinIO) is the
production target and only needs to implement the same three methods.
"""
from pathlib import Path
from typing import Protocol

from app.core.config import get_settings


class Storage(Protocol):
    def put(self, key: str, data: bytes) -> None: ...
    def get(self, key: str) -> bytes: ...
    def path_for(self, key: str) -> Path | None: ...


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _resolve(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if not p.is_relative_to(self.root):
            raise ValueError("invalid storage key")
        return p

    def put(self, key: str, data: bytes) -> None:
        p = self._resolve(key)
        if p.exists():
            # Objects are immutable: originals are never overwritten.
            raise FileExistsError(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def get(self, key: str) -> bytes:
        return self._resolve(key).read_bytes()

    def path_for(self, key: str) -> Path | None:
        return self._resolve(key)


_storage: Storage | None = None


def get_storage() -> Storage:
    global _storage
    if _storage is None:
        s = get_settings()
        if s.storage_backend != "local":
            raise NotImplementedError(f"storage backend {s.storage_backend!r} not implemented yet")
        _storage = LocalStorage(s.storage_local_root)
    return _storage

import uuid
from urllib.parse import quote

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, Response

from app.core.deps import CtxDep, get_owned
from app.core.storage import get_storage
from app.models import StoredFile

router = APIRouter(prefix="/files", tags=["files"])

# Uploaded content (notably SVG) must never run script in our origin.
SAFE_HEADERS = {
    "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=31536000, immutable",
}


@router.get("/{file_id}")
def get_file(file_id: uuid.UUID, ctx: CtxDep, download: bool = False):
    return serve_file(get_owned(ctx, StoredFile, file_id), download)


def serve_file(sf: StoredFile, download: bool = False, cache: str | None = None):
    disposition = "attachment" if download else "inline"
    headers = {**SAFE_HEADERS, "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(sf.original_filename)}"}
    if cache:
        headers["Cache-Control"] = cache
    storage = get_storage()
    path = storage.path_for(sf.storage_key)
    if path is not None:
        if not path.exists():
            raise HTTPException(404, "File missing from storage")
        return FileResponse(path, media_type=sf.content_type, headers=headers)
    return Response(storage.get(sf.storage_key), media_type=sf.content_type, headers=headers)

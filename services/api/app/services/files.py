import hashlib
import mimetypes
import uuid

from app.core.deps import Ctx
from app.core.storage import get_storage
from app.models import StoredFile


def save_file(ctx: Ctx, data: bytes, filename: str, kind: str, content_type: str | None = None) -> StoredFile:
    file_id = uuid.uuid4()
    safe_name = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)[-120:] or "file"
    key = f"{ctx.company_id}/{kind}/{file_id}/{safe_name}"
    get_storage().put(key, data)
    ct = content_type or mimetypes.guess_type(filename)[0] or "application/octet-stream"
    sf = StoredFile(
        id=file_id, company_id=ctx.company_id, storage_key=key, original_filename=filename[:300],
        content_type=ct, size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(),
        kind=kind, uploaded_by=ctx.user.id,
    )
    ctx.db.add(sf)
    return sf

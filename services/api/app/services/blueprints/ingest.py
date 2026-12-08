"""Blueprint file validation and preview generation.

File type is determined from content (magic bytes), never from the extension alone.
Originals are stored untouched; a raster preview (WebP) is derived for browsing/comparison
and will be the input to the Phase 3 reconstruction pipeline.
"""
import io
from dataclasses import dataclass, field

from PIL import Image

PREVIEW_MAX_PX = 2400


class UnsupportedBlueprint(ValueError):
    pass


@dataclass
class IngestResult:
    fmt: str  # pdf | png | jpeg | svg | dxf
    content_type: str
    preview: bytes | None = None
    preview_size: tuple[int, int] | None = None
    page_count: int | None = None
    processing: dict = field(default_factory=dict)


def sniff(data: bytes, filename: str) -> str:
    head = data[:2048]
    if head.startswith(b"%PDF-"):
        return "pdf"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if head.startswith(b"AC10"):
        raise UnsupportedBlueprint(
            "DWG files are not supported yet (no reliable open-source DWG reader). "
            "Please export the drawing to DXF or PDF from your CAD software."
        )
    text = head.decode("utf-8", errors="ignore").lstrip("﻿ \t\r\n").lower()
    if text.startswith("<?xml") or text.startswith("<svg") or text.startswith("<!doctype svg"):
        if "<svg" in data[:65536].decode("utf-8", errors="ignore").lower():
            return "svg"
    if filename.lower().endswith(".dxf") and ("section" in text[:200] or text.startswith("0")):
        return "dxf"
    raise UnsupportedBlueprint("Unsupported file. Upload a PDF, PNG, JPG, SVG or DXF blueprint.")


def _to_preview(img: Image.Image) -> tuple[bytes, tuple[int, int]]:
    if img.mode not in ("RGB", "L"):
        bg = Image.new("RGB", img.size, "white")
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGBA")
            bg.paste(img, mask=img.split()[-1])
        else:
            bg.paste(img.convert("RGB"))
        img = bg
    img.thumbnail((PREVIEW_MAX_PX, PREVIEW_MAX_PX), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=88, method=4)
    return buf.getvalue(), img.size


def ingest(data: bytes, filename: str) -> IngestResult:
    fmt = sniff(data, filename)
    if fmt == "pdf":
        import pypdfium2 as pdfium

        try:
            pdf = pdfium.PdfDocument(data)
        except pdfium.PdfiumError as e:
            raise UnsupportedBlueprint(f"Could not read PDF: {e}")
        try:
            pages = len(pdf)
            if pages == 0:
                raise UnsupportedBlueprint("PDF has no pages")
            page = pdf[0]
            w_pt, h_pt = page.get_size()
            scale = min(PREVIEW_MAX_PX / max(w_pt, h_pt), 300 / 72)
            img = page.render(scale=scale).to_pil()
            preview, size = _to_preview(img)
        finally:
            pdf.close()
        return IngestResult(fmt, "application/pdf", preview, size, pages,
                            {"preview": "ok", "note": "Preview shows page 1" if pages > 1 else None})
    if fmt in ("png", "jpeg"):
        try:
            img = Image.open(io.BytesIO(data))
            img.load()
        except Exception as e:  # noqa: BLE001 - Pillow raises many types
            raise UnsupportedBlueprint(f"Could not read image: {e}")
        preview, size = _to_preview(img)
        return IngestResult(fmt, f"image/{fmt}", preview, size, 1, {"preview": "ok"})
    if fmt == "svg":
        # Rendered natively by the browser from the original, served with a sandbox CSP.
        return IngestResult(fmt, "image/svg+xml", None, None, 1, {"preview": "native_svg"})
    return IngestResult(fmt, "application/dxf", None, None, None,
                        {"preview": "unavailable", "reason": "DXF preview rendering is not implemented yet"})

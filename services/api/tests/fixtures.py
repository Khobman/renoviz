import io

from PIL import Image, ImageDraw


def plan_png(variant: int = 0) -> bytes:
    """A simple synthetic floor plan drawing (black walls on white)."""
    img = Image.new("RGB", (800, 600), "white")
    d = ImageDraw.Draw(img)
    d.rectangle([50, 50, 750, 550], outline="black", width=12)
    d.line([400, 50, 400, 550 if variant == 0 else 350], fill="black", width=8)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def plan_pdf() -> bytes:
    img = Image.open(io.BytesIO(plan_png()))
    buf = io.BytesIO()
    img.save(buf, "PDF")
    return buf.getvalue()


SVG = b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect x="5" y="5" width="90" height="90" fill="none" stroke="black"/></svg>'

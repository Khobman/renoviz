"""Raster blueprint -> structured FloorPlan (Phase 3, first version).

Pipeline (classical computer vision, no generative guessing):
 1. binarise (Otsu) and estimate the wall stroke thickness from a morphological opening sweep
 2. keep only thick strokes (walls); text, dimension lines, door swings and window glazing lines are thin
 3. split the wall mask into horizontal and vertical runs and turn each run into a centre-line segment
 4. merge collinear runs; the gaps between them become openings, classified as
    window (thin parallel glazing lines in the gap), door (swing arc beside the gap) or plain opening
 5. snap wall ends onto perpendicular walls so corners and T-junctions close
 6. rooms = enclosed free-space regions once openings are bridged
 7. scale: px/m inferred from the median door width (assumed 0.85 m), else from wall thickness
    (assumed 0.15 m). Always flagged `inferred` until the user calibrates.

Limits (stated in the UI too): axis-aligned walls only, one drawing per image, no OCR of
room names or dimension text, curved walls ignored.
"""
from dataclasses import dataclass, field

import cv2
import numpy as np

ASSUMED_DOOR_M = 0.85
ASSUMED_WALL_M = 0.15


@dataclass
class Seg:
    horizontal: bool
    c: float  # centre-line coordinate (y for horizontal, x for vertical)
    a: float  # start along the run
    b: float  # end along the run
    t: float  # thickness px
    openings: list = field(default_factory=list)  # (a, b, kind, confidence)


def _binarise(gray: np.ndarray) -> np.ndarray:
    blur = cv2.GaussianBlur(gray, (3, 3), 0)
    _, bw = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    return bw


def _wall_kernel(bw: np.ndarray) -> tuple[int, int]:
    """Opening sweep: thin strokes (text, dimension lines, swings) vanish at small kernel sizes,
    then the ink area plateaus while only walls remain, until the kernel exceeds the thickest wall.
    Returns (kernel that keeps every wall but no annotation, thickest wall in px)."""
    total = max(1, int(cv2.countNonZero(bw)))
    prev = total
    ks = ke = None
    for k in range(2, 81):
        area = int(cv2.countNonZero(cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))))
        ratio = area / max(prev, 1)
        if ks is None and k >= 3 and ratio > 0.9 and area > total * 0.05:
            ks = k
        if area < total * 0.02:
            ke = k
            break
        prev = area
    ks = ks or 3
    ke = ke or 40
    # thinnest walls disappear somewhere inside the plateau; stay well under that
    return max(ks, int(ks + (ke - ks) * 0.3)), ke


def _runs(mask: np.ndarray, horizontal: bool, min_len: int) -> list[Seg]:
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)
    segs = []
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        length, thick = (w, h) if horizontal else (h, w)
        if length < min_len or length < thick * 1.5:
            continue
        comp = labels[y:y + h, x:x + w] == i
        # robust thickness: median ink count across the run
        prof = comp.sum(axis=0 if horizontal else 1)
        t = float(np.median(prof[prof > 0]))
        coords = np.nonzero(comp.any(axis=1 if horizontal else 0))[0]
        c = (y if horizontal else x) + float(np.median(coords))
        a = float(x if horizontal else y)
        segs.append(Seg(horizontal, c, a, a + length, t))
    return segs


def _merge_collinear(segs: list[Seg], bw: np.ndarray, wall: np.ndarray, max_gap: float) -> list[Seg]:
    segs = sorted(segs, key=lambda s: (round(s.c / max(s.t, 1)), s.a))
    out: list[Seg] = []
    for s in sorted(segs, key=lambda s: s.a):
        target = None
        for o in out:
            if abs(o.c - s.c) <= max(o.t, s.t) * 0.6 and s.a - o.b <= max_gap and s.a >= o.a - 1:
                if target is None or s.a - o.b < s.a - target.b:
                    target = o
        if target is None:
            out.append(s)
            continue
        gap = s.a - target.b
        if gap > max(target.t, 3):
            kind, conf = _classify_gap(bw, wall, target, target.b, s.a)
            target.openings.append((target.b, s.a, kind, conf))
        target.t = (target.t * (target.b - target.a) + s.t * (s.b - s.a)) / ((target.b - target.a) + (s.b - s.a))
        target.b = max(target.b, s.b)
        target.openings.extend(s.openings)
    return out


def _region(img: np.ndarray, horizontal: bool, c: float, a: float, b: float, half: float) -> np.ndarray:
    H, W = img.shape
    if horizontal:
        return img[max(0, int(c - half)):min(H, int(c + half) + 1), max(0, int(a)):min(W, int(b))]
    return img[max(0, int(a)):min(H, int(b)), max(0, int(c - half)):min(W, int(c + half) + 1)]


def _classify_gap(bw, wall, seg: Seg, a: float, b: float) -> tuple[str, float]:
    thin = cv2.subtract(bw, wall)
    inside = _region(thin, seg.horizontal, seg.c, a + 1, b - 1, seg.t / 2)
    # glazing: thin lines running along the wall inside the gap
    if inside.size:
        along = inside.mean(axis=1 if seg.horizontal else 0) / 255
        if (along > 0.6).sum() >= 2:
            return "window", 0.8
    width = b - a
    best = 0.0
    for side in (-1, 1):
        reg = _region(thin, seg.horizontal, seg.c + side * (seg.t / 2 + width / 2), a - 2, b + 2, width / 2)
        if reg.size:
            best = max(best, cv2.countNonZero(reg) / max(width, 1))
    if best > 1.0:  # an arc of radius w has ~1.57 w of ink, plus the leaf ~w
        return "door", min(0.9, 0.5 + best / 6)
    return "opening", 0.5


def _snap(segs: list[Seg]) -> None:
    hs = [s for s in segs if s.horizontal]
    vs = [s for s in segs if not s.horizontal]
    for group, others in ((hs, vs), (vs, hs)):
        for s in group:
            for end in ("a", "b"):
                p = getattr(s, end)
                best = None
                for o in others:
                    tol = max(o.t, s.t) * 1.2
                    if abs(o.c - p) <= tol and o.a - tol <= s.c <= o.b + tol:
                        if best is None or abs(o.c - p) < abs(best.c - p):
                            best = o
                if best is not None:
                    setattr(s, end, best.c)
                    best.a, best.b = min(best.a, s.c), max(best.b, s.c)
                else:
                    # free end: run ends at the outer face, centre-line ends half a thickness in
                    setattr(s, end, p + (s.t / 2 if end == "a" else -s.t / 2))


def _rooms(wall: np.ndarray, segs: list[Seg], min_area_px: float) -> list[np.ndarray]:
    closed = wall.copy()
    for s in segs:
        for a, b, _, _ in s.openings:
            t = max(int(round(s.t)), 2)
            if s.horizontal:
                cv2.line(closed, (int(a) - 2, int(s.c)), (int(b) + 2, int(s.c)), 255, t)
            else:
                cv2.line(closed, (int(s.c), int(a) - 2), (int(s.c), int(b) + 2), 255, t)
    free = cv2.bitwise_not(closed)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    H, W = free.shape
    t_med = int(np.median([s.t for s in segs])) if segs else 4
    polys = []
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if x == 0 or y == 0 or x + w >= W or y + h >= H or area < min_area_px:
            continue
        m = (labels == i).astype(np.uint8) * 255
        # grow to the wall centre-lines so floors meet the walls
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_RECT, (t_med + 1, t_med + 1)))
        cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        c = max(cnts, key=cv2.contourArea)
        approx = cv2.approxPolyDP(c, 0.01 * cv2.arcLength(c, True), True).reshape(-1, 2)
        if len(approx) >= 3:
            polys.append(approx.astype(float))
    return polys


def reconstruct_image(image_bytes: bytes) -> dict:
    """Returns a FloorPlan-shaped dict (metres) plus `calibration` and a `report`."""
    arr = np.frombuffer(image_bytes, np.uint8)
    gray = cv2.imdecode(arr, cv2.IMREAD_GRAYSCALE)
    if gray is None:
        raise ValueError("Could not decode blueprint image")
    H, W = gray.shape
    bw = _binarise(gray)
    k, t_max = _wall_kernel(bw)
    wall = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))

    run_kernel = max(2 * t_max + 1, 9)  # longer than any wall is thick, so the cross direction is removed
    hmask = cv2.morphologyEx(wall, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (run_kernel, 1)))
    vmask = cv2.morphologyEx(wall, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, run_kernel)))
    min_len = run_kernel
    hs = _runs(hmask, True, min_len)
    vs = _runs(vmask, False, min_len)
    t_med = float(np.median([s.t for s in hs + vs])) if hs + vs else float(k)
    max_gap = t_med * 14  # openings up to ~2 m at typical scales
    segs = _merge_collinear(hs, bw, wall, max_gap) + _merge_collinear(vs, bw, wall, max_gap)
    segs = [s for s in segs if s.b - s.a > t_med * 2]
    _snap(segs)

    door_px = [b - a for s in segs for a, b, kind, _ in s.openings if kind == "door"]
    if len(door_px) >= 1:
        px_per_m = float(np.median(door_px)) / ASSUMED_DOOR_M
        method = f"median of {len(door_px)} detected door width(s), assuming {ASSUMED_DOOR_M} m doors"
    else:
        px_per_m = t_med / ASSUMED_WALL_M
        method = f"median wall thickness, assuming {ASSUMED_WALL_M} m walls"

    rooms_px = _rooms(wall, segs, min_area_px=(px_per_m ** 2) * 1.0)

    def m(v):
        return round(float(v) / px_per_m, 3)

    walls, openings = [], []
    for i, s in enumerate(segs):
        wid = f"w{i + 1}"
        if s.horizontal:
            start, end = (m(s.a), m(s.c)), (m(s.b), m(s.c))
        else:
            start, end = (m(s.c), m(s.a)), (m(s.c), m(s.b))
        length_m = m(s.b - s.a)
        walls.append({"id": wid, "start": start, "end": end, "thickness": max(0.05, m(s.t)), "height": None,
                      "provenance": "detected", "verified": False, "confidence": 0.8})
        for j, (a, b, kind, conf) in enumerate(s.openings):
            width = m(b - a)
            offset = m((a + b) / 2 - s.a)
            if offset - width / 2 < 0 or offset + width / 2 > length_m or width <= 0.1:
                continue
            is_window = kind == "window"
            openings.append({"id": f"{wid}_o{j + 1}", "wall_id": wid, "type": kind, "offset": offset, "width": width,
                             "height": 1.2 if is_window else 2.05, "sill_height": 0.9 if is_window else 0.0,
                             "provenance": "detected", "verified": False, "confidence": conf})
    rooms = [{"id": f"r{i + 1}", "name": f"Room {i + 1}", "polygon": [(m(x), m(y)) for x, y in poly],
              "ceiling_height": None, "provenance": "detected", "verified": False}
             for i, poly in enumerate(rooms_px)]
    return {
        "version": 1, "units": "m", "default_wall_height": 2.7, "default_wall_height_provenance": "inferred",
        "walls": walls, "openings": openings, "rooms": rooms,
        "calibration": {"px_per_m": round(px_per_m, 4), "provenance": "inferred", "method": method,
                        "image_width": W, "image_height": H},
        "report": {"wall_stroke_px": k, "median_wall_thickness_px": round(t_med, 1), "walls": len(walls),
                   "openings": {kk: sum(1 for o in openings if o["type"] == kk) for kk in ("door", "window", "opening")},
                   "rooms": len(rooms),
                   "limitations": ["Axis-aligned walls only", "Room names and printed dimensions are not read (no OCR)",
                                   "Opening heights and sill heights are assumed, not measured",
                                   "Scale is inferred until you calibrate it with a known length"]},
    }


def rooms_from_walls(plan: dict, px_per_m: float = 50.0) -> list[dict]:
    """Re-derives room polygons from (corrected) walls: rasterise walls with openings bridged,
    flood-fill enclosed space. Keeps names of existing rooms whose centre falls inside a new room."""
    walls = plan["walls"]
    if not walls:
        return []
    xs = [p[0] for w in walls for p in (w["start"], w["end"])]
    ys = [p[1] for w in walls for p in (w["start"], w["end"])]
    ox, oy = min(xs) - 1, min(ys) - 1
    W = int((max(xs) - ox + 1) * px_per_m)
    H = int((max(ys) - oy + 1) * px_per_m)
    mask = np.zeros((H, W), np.uint8)
    for w in walls:
        p1 = (int((w["start"][0] - ox) * px_per_m), int((w["start"][1] - oy) * px_per_m))
        p2 = (int((w["end"][0] - ox) * px_per_m), int((w["end"][1] - oy) * px_per_m))
        cv2.line(mask, p1, p2, 255, max(2, int(w["thickness"] * px_per_m)))
    free = cv2.bitwise_not(mask)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    old = plan.get("rooms", [])
    out, used = [], set()
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if x == 0 or y == 0 or x + w >= W or y + h >= H or area < px_per_m ** 2 * 1.0:
            continue
        m = (labels == i).astype(np.uint8) * 255
        t = int(np.median([wl["thickness"] for wl in walls]) * px_per_m / 2) * 2 + 1
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_RECT, (t, t)))
        cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        c = max(cnts, key=cv2.contourArea)
        approx = cv2.approxPolyDP(c, 0.01 * cv2.arcLength(c, True), True).reshape(-1, 2)
        poly = [(round(px / px_per_m + ox, 3), round(py / px_per_m + oy, 3)) for px, py in approx]
        name, rid, keep = f"Room {len(out) + 1}", f"r{len(out) + 1}", {}
        for r in old:
            cx = sum(p[0] for p in r["polygon"]) / len(r["polygon"])
            cy = sum(p[1] for p in r["polygon"]) / len(r["polygon"])
            if r["id"] not in used and cv2.pointPolygonTest(approx.astype(np.float32), ((cx - ox) * px_per_m, (cy - oy) * px_per_m), False) >= 0:
                name, rid = r["name"], r["id"]
                keep = {"ceiling_height": r.get("ceiling_height")}
                break
        while rid in used:
            rid += "_"
        used.add(rid)
        out.append({"id": rid, "name": name, "polygon": poly, "provenance": "inferred", "verified": False, **keep})
    return out

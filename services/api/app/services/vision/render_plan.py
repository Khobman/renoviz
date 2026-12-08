"""Draws a FloorPlan as a conventional 2D architectural drawing (thick poché walls, door swings,
window lines, room labels, dimension strings). Used to generate ground-truth test images for the
reconstruction pipeline, and later for plan exports."""
import math

import cv2
import numpy as np

from app.services.geometry.floorplan import FloorPlan


def render_plan(plan: FloorPlan, px_per_m: float = 60.0, margin_m: float = 1.5, annotate: bool = True) -> tuple[np.ndarray, dict]:
    xs = [p for w in plan.walls for p in (w.start[0], w.end[0])]
    ys = [p for w in plan.walls for p in (w.start[1], w.end[1])]
    ox, oy = min(xs) - margin_m, min(ys) - margin_m
    W = int((max(xs) - ox + margin_m) * px_per_m)
    H = int((max(ys) - oy + margin_m) * px_per_m)
    img = np.full((H, W), 255, np.uint8)

    def P(x, y):
        return (int(round((x - ox) * px_per_m)), int(round((y - oy) * px_per_m)))

    walls = {w.id: w for w in plan.walls}
    for w in plan.walls:
        dx, dy = w.end[0] - w.start[0], w.end[1] - w.start[1]
        L = math.hypot(dx, dy)
        ux, uy = dx / L, dy / L
        nx, ny = -uy * w.thickness / 2, ux * w.thickness / 2
        ex, ey = ux * w.thickness / 2, uy * w.thickness / 2
        pts = [P(w.start[0] - ex + nx, w.start[1] - ey + ny), P(w.end[0] + ex + nx, w.end[1] + ey + ny),
               P(w.end[0] + ex - nx, w.end[1] + ey - ny), P(w.start[0] - ex - nx, w.start[1] - ey - ny)]
        cv2.fillPoly(img, [np.array(pts, np.int32)], 0)

    line = max(1, int(px_per_m * 0.02))
    for o in plan.openings:
        w = walls[o.wall_id]
        dx, dy = w.end[0] - w.start[0], w.end[1] - w.start[1]
        L = math.hypot(dx, dy)
        ux, uy = dx / L, dy / L
        nx, ny = -uy * (w.thickness / 2 + 0.01), ux * (w.thickness / 2 + 0.01)
        a = (w.start[0] + ux * (o.offset - o.width / 2), w.start[1] + uy * (o.offset - o.width / 2))
        b = (w.start[0] + ux * (o.offset + o.width / 2), w.start[1] + uy * (o.offset + o.width / 2))
        gap = [P(a[0] + nx, a[1] + ny), P(b[0] + nx, b[1] + ny), P(b[0] - nx, b[1] - ny), P(a[0] - nx, a[1] - ny)]
        cv2.fillPoly(img, [np.array(gap, np.int32)], 255)
        if o.type == "window":
            for f in (-0.33, 0, 0.33):
                cv2.line(img, P(a[0] + nx * f * 2.5, a[1] + ny * f * 2.5), P(b[0] + nx * f * 2.5, b[1] + ny * f * 2.5), 0, line)
            for e in (a, b):
                cv2.line(img, P(e[0] + nx, e[1] + ny), P(e[0] - nx, e[1] - ny), 0, line)
        elif o.type == "door":
            # leaf perpendicular to the wall, hinged at `a`, plus the quarter-circle swing
            sx, sy = -uy, ux
            tip = (a[0] + sx * o.width, a[1] + sy * o.width)
            cv2.line(img, P(*a), P(*tip), 0, line)
            ang0 = math.degrees(math.atan2(uy, ux))
            ang1 = math.degrees(math.atan2(sy, sx))
            r = int(o.width * px_per_m)
            start, end = sorted((ang0, ang1)) if abs(ang1 - ang0) <= 180 else sorted((ang0, ang1 + 360))
            cv2.ellipse(img, P(*a), (r, r), 0, start, end, 0, line)

    if annotate:
        for r in plan.rooms:
            cx = sum(p[0] for p in r.polygon) / len(r.polygon)
            cy = sum(p[1] for p in r.polygon) / len(r.polygon)
            text = r.name.upper()
            scale = px_per_m / 120
            (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, scale, 1)
            cv2.putText(img, text, (P(cx, cy)[0] - tw // 2, P(cx, cy)[1] + th // 2), cv2.FONT_HERSHEY_SIMPLEX, scale, 0, 1, cv2.LINE_AA)
        # overall dimension string above the plan
        y = min(ys) - 0.8
        cv2.line(img, P(min(xs), y), P(max(xs), y), 0, 1)
        for x in (min(xs), max(xs)):
            cv2.line(img, P(x, y - 0.15), P(x, y + 0.15), 0, 1)
        label = f"{max(xs) - min(xs):.2f} m"
        cv2.putText(img, label, (P((min(xs) + max(xs)) / 2, y - 0.1)[0] - 30, P(0, y - 0.1)[1]), cv2.FONT_HERSHEY_SIMPLEX, px_per_m / 140, 0, 1, cv2.LINE_AA)
    return img, {"px_per_m": px_per_m, "origin_m": (ox, oy)}

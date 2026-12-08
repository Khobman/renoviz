import type { CameraPreset, FloorPlan } from "@/lib/types";

function centroid(poly: [number, number][]) {
  return [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
}

/** Eye-level (1.5 m) view from inside one corner of each room's bounding box towards the opposite side. */
export function roomViews(plan: FloorPlan | null): CameraPreset[] {
  return (plan?.rooms ?? []).map((r) => {
    const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const inset = Math.min(0.45, (x1 - x0) / 4, (y1 - y0) / 4);
    const [cx, cy] = centroid(r.polygon);
    return { name: r.name, position: [x1 - inset, 1.5, y1 - inset], target: [cx - (x1 - cx) * 0.3, 1.2, cy - (y1 - cy) * 0.3], fov: 65 };
  });
}

export function roomCentroid(poly: [number, number][]) {
  return centroid(poly);
}

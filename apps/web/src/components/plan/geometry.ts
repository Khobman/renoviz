import type { FloorPlan } from "@/lib/types";

export type Pt = [number, number];
export type Wall = FloorPlan["walls"][number];
export type Opening = FloorPlan["openings"][number];

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const wallLength = (w: Wall) => dist(w.start, w.end);

/** Closest point on a wall's centre line: returns distance along the wall and perpendicular distance. */
export function project(w: Wall, p: Pt): { along: number; off: number } {
  const L = wallLength(w);
  const ux = (w.end[0] - w.start[0]) / L, uy = (w.end[1] - w.start[1]) / L;
  const dx = p[0] - w.start[0], dy = p[1] - w.start[1];
  return { along: dx * ux + dy * uy, off: Math.abs(-uy * dx + ux * dy) };
}

export function pointAlong(w: Wall, t: number): Pt {
  const L = wallLength(w);
  return [w.start[0] + ((w.end[0] - w.start[0]) * t) / L, w.start[1] + ((w.end[1] - w.start[1]) * t) / L];
}

export function polyArea(poly: Pt[]) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; s += x1 * y2 - x2 * y1; }
  return Math.abs(s) / 2;
}

export const centroid = (poly: Pt[]): Pt => [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];

/** Snap to nearby wall endpoints, else to a 5 cm grid; straighten nearly-orthogonal segments from `from`. */
export function snap(p: Pt, plan: FloorPlan, from?: Pt, exclude?: (w: Wall, end: "start" | "end") => boolean, tol = 0.2): Pt {
  let best: Pt | null = null, bd = tol;
  for (const w of plan.walls) for (const e of ["start", "end"] as const) {
    if (exclude?.(w, e)) continue;
    const d = dist(p, w[e]);
    if (d < bd) { bd = d; best = w[e]; }
  }
  if (best) return [best[0], best[1]];
  let q: Pt = [Math.round(p[0] / 0.05) * 0.05, Math.round(p[1] / 0.05) * 0.05];
  if (from) {
    const dx = Math.abs(q[0] - from[0]), dy = Math.abs(q[1] - from[1]);
    if (dy < dx * 0.09) q = [q[0], from[1]];
    else if (dx < dy * 0.09) q = [from[0], q[1]];
  }
  return q;
}

/** Keep openings within their wall after the wall changed length. */
export function clampOpenings(plan: FloorPlan, wallId: string) {
  const w = plan.walls.find((x) => x.id === wallId);
  if (!w) return;
  const L = wallLength(w);
  plan.openings = plan.openings.filter((o) => o.wall_id !== wallId || o.width < L - 0.02);
  for (const o of plan.openings) if (o.wall_id === wallId) o.offset = Math.min(Math.max(o.offset, o.width / 2), L - o.width / 2);
}

export function nextId(prefix: string, ids: string[]) {
  let i = ids.length + 1;
  while (ids.includes(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

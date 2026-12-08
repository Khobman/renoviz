"use client";
import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCan } from "@/components/session";
import { api, fileUrl, useApi } from "@/lib/api";
import { SOURCE_LABEL } from "@/lib/format";
import type { FloorPlan, Model3D, ModelRevision } from "@/lib/types";
import { centroid, clampOpenings, dist, nextId, pointAlong, polyArea, project, snap, wallLength, type Opening, type Pt, type Wall } from "./geometry";

type Tool = "select" | "wall" | "door" | "window" | "calibrate";
type Sel = { kind: "wall" | "opening" | "room"; id: string } | null;
type Drag =
  | { type: "end"; wallId: string; end: "start" | "end"; linked: { wallId: string; end: "start" | "end" }[] }
  | { type: "wall"; wallId: string; from: Pt; orig: FloorPlan }
  | { type: "opening"; id: string }
  | { type: "pan"; from: { x: number; y: number }; vb: VB };
type VB = { x: number; y: number; w: number; h: number };

const PROV_COLOR: Record<string, string> = { detected: "#4f8fd6", inferred: "#d89a4a", manual: "#4caf7a", sample: "#c9a876" };
const OPEN_COLOR: Record<string, string> = { door: "#e0685a", window: "#5ac8e0", opening: "#bbbbbb" };

export function PlanEditor({ rev }: { rev: ModelRevision }) {
  const router = useRouter();
  const canEdit = useCan("designer");
  const { data: model } = useApi<Model3D>(`/models/${rev.model_id}`);
  const [plan, setPlanRaw] = useState<FloorPlan>(() => structuredClone(rev.floorplan!));
  const undoStack = useRef<FloorPlan[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [tool, setTool] = useState<Tool>("select");
  const [sel, setSel] = useState<Sel>(null);
  const [draft, setDraft] = useState<Pt | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const [showBg, setShowBg] = useState(true);
  const [bgOpacity, setBgOpacity] = useState(0.55);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);

  const cal = plan.calibration;
  const bg = cal?.preview_file_id && cal.image_width && cal.image_height
    ? { url: fileUrl(cal.preview_file_id), w: cal.image_width / cal.px_per_m, h: cal.image_height / cal.px_per_m } : null;

  const initialVB = useMemo<VB>(() => {
    if (bg) return { x: 0, y: 0, w: bg.w, h: bg.h };
    const xs = plan.walls.flatMap((w) => [w.start[0], w.end[0]]), ys = plan.walls.flatMap((w) => [w.start[1], w.end[1]]);
    const x0 = Math.min(...xs) - 1.5, y0 = Math.min(...ys) - 1.5;
    return { x: x0, y: y0, w: Math.max(...xs) + 1.5 - x0, h: Math.max(...ys) + 1.5 - y0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [vb, setVB] = useState<VB>(initialVB);

  const setPlan = useCallback((fn: (p: FloorPlan) => void, record = true) => {
    setPlanRaw((cur) => {
      if (record) { undoStack.current = [...undoStack.current.slice(-49), cur]; setUndoCount(undoStack.current.length); }
      const n = structuredClone(cur);
      fn(n);
      return n;
    });
  }, []);
  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (prev) { setPlanRaw(prev); setSel(null); }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if ((e.metaKey || e.ctrlKey) && e.key === "z") { e.preventDefault(); undo(); }
      if (e.key === "Escape") { setDraft(null); setTool("select"); }
      if ((e.key === "Delete" || e.key === "Backspace") && sel && canEdit) { e.preventDefault(); remove(sel); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toPlan = (e: { clientX: number; clientY: number }): Pt => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };
  const px = vb.w / (svgRef.current?.clientWidth || 1000); // metres per screen pixel

  function remove(s: NonNullable<Sel>) {
    setPlan((p) => {
      if (s.kind === "wall") { p.walls = p.walls.filter((w) => w.id !== s.id); p.openings = p.openings.filter((o) => o.wall_id !== s.id); }
      if (s.kind === "opening") p.openings = p.openings.filter((o) => o.id !== s.id);
      if (s.kind === "room") p.rooms = p.rooms.filter((r) => r.id !== s.id);
    });
    setSel(null);
  }

  function nearestWall(p: Pt, maxOff = 0.6): { w: Wall; along: number } | null {
    let best: { w: Wall; along: number; off: number } | null = null;
    for (const w of plan.walls) {
      const { along, off } = project(w, p);
      if (along < 0 || along > wallLength(w) || off > Math.max(maxOff, w.thickness)) continue;
      if (!best || off < best.off) best = { w, along, off };
    }
    return best;
  }

  function onDown(e: React.PointerEvent) {
    const p = toPlan(e);
    const target = (e.target as SVGElement).dataset;
    if (e.button === 1 || (tool === "select" && !target.kind) || e.altKey) {
      drag.current = { type: "pan", from: { x: e.clientX, y: e.clientY }, vb };
      if (tool === "select" && !target.kind) setSel(null);
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      return;
    }
    if (!canEdit && tool !== "select") return;
    if (tool === "wall" || tool === "calibrate") {
      const q = tool === "wall" ? snap(p, plan, draft ?? undefined) : p;
      if (!draft) { setDraft(q); return; }
      if (dist(draft, q) < 0.1) return;
      if (tool === "wall") {
        const id = nextId("w", plan.walls.map((w) => w.id));
        setPlan((pl) => { pl.walls.push({ id, start: draft, end: q, thickness: 0.12, height: null, provenance: "manual", verified: true }); });
        setDraft(q); // continue a chain; Esc to stop
      } else {
        const measured = dist(draft, q);
        const input = window.prompt(`Measured ${measured.toFixed(3)} m on the plan. Enter the real length in metres:`);
        setDraft(null);
        setTool("select");
        const real = input ? parseFloat(input.replace(",", ".")) : NaN;
        if (!(real > 0)) return;
        const k = real / measured;
        setPlan((pl) => {
          const S = (pt: Pt): Pt => [pt[0] * k, pt[1] * k];
          pl.walls.forEach((w) => { w.start = S(w.start); w.end = S(w.end); w.thickness = +(w.thickness * k).toFixed(3); });
          pl.openings.forEach((o) => { o.offset *= k; o.width = +(o.width * k).toFixed(3); });
          pl.rooms.forEach((r) => { r.polygon = r.polygon.map(S); });
          if (pl.calibration) pl.calibration = { ...pl.calibration, px_per_m: pl.calibration.px_per_m / k, provenance: "manual", method: `Calibrated by user: ${measured.toFixed(3)} m on plan = ${real} m` };
        });
        setVB((v) => ({ x: v.x * k, y: v.y * k, w: v.w * k, h: v.h * k }));
      }
      return;
    }
    if (tool === "door" || tool === "window") {
      const hit = nearestWall(p);
      if (!hit) return;
      const width = tool === "door" ? 0.85 : 1.2;
      const L = wallLength(hit.w);
      if (L < width + 0.05) return setErr("That wall is too short for this opening.");
      const id = nextId(`${hit.w.id}_o`, plan.openings.map((o) => o.id));
      setPlan((pl) => {
        pl.openings.push({ id, wall_id: hit.w.id, type: tool, offset: Math.min(Math.max(hit.along, width / 2), L - width / 2), width,
          height: tool === "door" ? 2.05 : 1.2, sill_height: tool === "door" ? 0 : 0.9, provenance: "manual", verified: true });
      });
      setSel({ kind: "opening", id });
      setTool("select");
      return;
    }
    // select tool on an element
    const { kind, id, end } = target as { kind?: string; id?: string; end?: "start" | "end" };
    if (!kind || !id) return;
    if (kind === "handle" && end && canEdit) {
      const w = plan.walls.find((x) => x.id === id)!;
      const pos = w[end];
      const linked = plan.walls.flatMap((o) => (["start", "end"] as const).filter((en) => !(o.id === id && en === end) && dist(o[en], pos) < 1e-3).map((en) => ({ wallId: o.id, end: en })));
      undoStack.current.push(structuredClone(plan)); setUndoCount(undoStack.current.length);
      drag.current = { type: "end", wallId: id, end, linked };
    } else if (kind === "wall") {
      setSel({ kind: "wall", id });
      if (canEdit) { undoStack.current.push(structuredClone(plan)); setUndoCount(undoStack.current.length); drag.current = { type: "wall", wallId: id, from: p, orig: structuredClone(plan) }; }
    } else if (kind === "opening") {
      setSel({ kind: "opening", id });
      if (canEdit) { undoStack.current.push(structuredClone(plan)); setUndoCount(undoStack.current.length); drag.current = { type: "opening", id }; }
    } else if (kind === "room") setSel({ kind: "room", id });
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }

  function onMove(e: React.PointerEvent) {
    const p = toPlan(e);
    setHover(tool === "wall" ? snap(p, plan, draft ?? undefined) : p);
    const d = drag.current;
    if (!d) return;
    if (d.type === "pan") {
      const k = vb.w / (svgRef.current?.clientWidth || 1);
      setVB({ ...d.vb, x: d.vb.x - (e.clientX - d.from.x) * k, y: d.vb.y - (e.clientY - d.from.y) * k });
    } else if (d.type === "end") {
      const w = plan.walls.find((x) => x.id === d.wallId)!;
      const other = w[d.end === "start" ? "end" : "start"];
      const ex = new Set([`${d.wallId}:${d.end}`, ...d.linked.map((l) => `${l.wallId}:${l.end}`)]);
      const q = snap(p, plan, other, (ww, en) => ex.has(`${ww.id}:${en}`));
      setPlan((pl) => {
        for (const t of [{ wallId: d.wallId, end: d.end }, ...d.linked]) {
          const ww = pl.walls.find((x) => x.id === t.wallId)!;
          ww[t.end] = q;
          ww.provenance = "manual"; ww.verified = true;
          clampOpenings(pl, ww.id);
        }
      }, false);
    } else if (d.type === "wall") {
      // move the wall perpendicular to itself; connected wall ends follow
      const o = d.orig.walls.find((x) => x.id === d.wallId)!;
      const L = wallLength(o);
      const nx = -(o.end[1] - o.start[1]) / L, ny = (o.end[0] - o.start[0]) / L;
      const off = Math.round(((p[0] - d.from[0]) * nx + (p[1] - d.from[1]) * ny) / 0.01) * 0.01;
      setPlan((pl) => {
        pl.walls = d.orig.walls.map((ow) => {
          const nw = structuredClone(ow);
          for (const en of ["start", "end"] as const) {
            // ends joined to this wall (corners, and T-junctions that butt into its centre line) follow it
            const onIt = (() => { const pr = project(o, ow[en]); return pr.off < 0.01 && pr.along > -0.01 && pr.along < L + 0.01; })();
            if (ow.id === d.wallId || onIt) {
              nw[en] = [ow[en][0] + nx * off, ow[en][1] + ny * off];
            }
          }
          if (ow.id === d.wallId) { nw.provenance = "manual"; nw.verified = true; }
          return nw;
        });
        for (const w of pl.walls) clampOpenings(pl, w.id);
      }, false);
    } else if (d.type === "opening") {
      setPlan((pl) => {
        const op = pl.openings.find((x) => x.id === d.id)!;
        const w = pl.walls.find((x) => x.id === op.wall_id)!;
        const L = wallLength(w);
        op.offset = Math.min(Math.max(Math.round(project(w, p).along / 0.01) * 0.01, op.width / 2), L - op.width / 2);
        op.provenance = "manual"; op.verified = true;
      }, false);
    }
  }

  function onWheel(e: React.WheelEvent) {
    const p = toPlan(e);
    const k = e.deltaY < 0 ? 1 / 1.15 : 1.15;
    setVB((v) => ({ x: p[0] - (p[0] - v.x) * k, y: p[1] - (p[1] - v.y) * k, w: v.w * k, h: v.h * k }));
  }

  const dirty = JSON.stringify(plan) !== JSON.stringify(rev.floorplan);
  const unverified = plan.walls.filter((w) => !w.verified).length + plan.openings.filter((o) => !o.verified).length + plan.rooms.filter((r) => !r.verified).length;

  async function save(open3d: boolean) {
    setBusy(open3d ? "3d" : "save"); setErr(null);
    const description = window.prompt("Describe this correction:", unverified ? "Corrected detected plan" : "Verified floor plan");
    if (description === null) { setBusy(null); return; }
    try {
      const r = await api<ModelRevision>(`/model-revisions/${rev.id}/revisions`, { method: "POST", json: { floorplan: plan, description } });
      router.push(open3d ? `/studio/${r.id}` : `/plan/${r.id}`);
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); setBusy(null); }
  }

  async function detectRooms() {
    setBusy("rooms"); setErr(null);
    try {
      const { rooms } = await api<{ rooms: FloorPlan["rooms"] }>("/floorplans/detect-rooms", { method: "POST", json: { floorplan: plan } });
      setPlan((p) => { p.rooms = rooms; });
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } finally { setBusy(null); }
  }

  const selWall = sel?.kind === "wall" ? plan.walls.find((w) => w.id === sel.id) : undefined;
  const selOpening = sel?.kind === "opening" ? plan.openings.find((o) => o.id === sel.id) : undefined;
  const selRoom = sel?.kind === "room" ? plan.rooms.find((r) => r.id === sel.id) : undefined;
  const lw = Math.max(px * 1.5, 0.01);

  return (
    <div className="flex h-screen flex-col bg-studio text-[#e8e6e1]">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-studio-line px-4 text-sm">
        <button onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))} className="text-[#999] hover:text-white">← Back</button>
        <span className="font-display text-lg">{model?.name ?? "…"}</span>
        <select value={rev.id} onChange={(e) => router.push(`/plan/${e.target.value}`)} className="rounded border border-studio-line bg-studio-2 px-2 py-1 text-xs" aria-label="Revision">
          {model?.revisions.map((r) => <option key={r.id} value={r.id}>v{r.version_number} · {r.description ?? r.status}</option>)}
        </select>
        <span className="rounded border border-studio-line px-2 py-0.5 text-[11px] text-[#aaa]">{SOURCE_LABEL[rev.source]}</span>
        <span className="text-[11px] text-[#aaa]">Floor plan editor</span>
        <div className="ml-auto flex items-center gap-2">
          <Link href={`/studio/${rev.id}`} className="rounded-md px-3 py-1.5 text-xs text-[#bbb] hover:bg-studio-3">View this revision in 3D</Link>
          {canEdit && <>
            <button disabled={!dirty || !!busy} onClick={() => save(false)} className="rounded-md bg-studio-3 px-3 py-1.5 text-xs disabled:text-[#666]">{busy === "save" ? "Saving…" : "Save revision"}</button>
            <button disabled={!dirty || !!busy} onClick={() => save(true)} className="rounded-md bg-[#c9a876] px-3 py-1.5 text-xs font-medium text-studio disabled:bg-studio-3 disabled:text-[#666]">{busy === "3d" ? "Building…" : "Save & build 3D"}</button>
          </>}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="w-52 shrink-0 space-y-4 overflow-y-auto border-r border-studio-line bg-studio-2 p-3 text-xs">
          <div>
            <div className="mb-2 text-[10px] uppercase tracking-[0.16em] text-[#777]">Tools</div>
            {([["select", "Select / move", "Drag walls, wall ends, openings. Drag empty space to pan."], ["wall", "Draw wall", "Click start, click end. Keeps chaining; Esc to stop."], ["door", "Add door", "Click on a wall."], ["window", "Add window", "Click on a wall."], ["calibrate", "Calibrate scale", "Click both ends of a known length."]] as [Tool, string, string][])
              .filter(([t]) => canEdit || t === "select").map(([t, label, hint]) => (
                <button key={t} title={hint} onClick={() => { setTool(t); setDraft(null); }} className={clsx("mb-1 block w-full rounded px-2 py-1.5 text-left", tool === t ? "bg-[#e8e6e1] text-studio" : "text-[#bbb] hover:bg-studio-3")}>{label}</button>
              ))}
            <p className="mt-1 text-[10px] text-[#666]">{tool === "select" ? "Scroll to zoom · Delete removes selection · Ctrl+Z undo" : tool === "calibrate" ? "Pick two points whose real distance you know, e.g. a dimensioned wall." : tool === "wall" ? "Snaps to wall ends and a 5 cm grid." : "Click on a wall to place it."}</p>
          </div>
          <div className="border-t border-studio-line pt-3">
            <div className="mb-2 text-[10px] uppercase tracking-[0.16em] text-[#777]">Scale</div>
            {cal ? (
              <div className={clsx("rounded border p-2", cal.provenance === "manual" ? "border-[#4caf7a]/50" : "border-dashed border-[#d89a4a]")}>
                <div className="text-white">{cal.provenance === "manual" ? "Calibrated" : "Estimated, not calibrated"}</div>
                <div className="mt-1 text-[10px] text-[#999]">{cal.method}</div>
                {cal.provenance !== "manual" && canEdit && <button onClick={() => { setTool("calibrate"); setDraft(null); }} className="mt-2 text-[#c9a876] hover:underline">Calibrate now</button>}
              </div>
            ) : <p className="text-[#777]">No source drawing attached.</p>}
          </div>
          {bg && (
            <div className="border-t border-studio-line pt-3">
              <label className="flex items-center gap-2"><input type="checkbox" checked={showBg} onChange={(e) => setShowBg(e.target.checked)} /> Show blueprint</label>
              <input type="range" min={0.1} max={1} step={0.05} value={bgOpacity} onChange={(e) => setBgOpacity(+e.target.value)} className="mt-2 w-full accent-[#c9a876]" aria-label="Blueprint opacity" />
            </div>
          )}
          <div className="border-t border-studio-line pt-3 text-[10px] text-[#999]">
            <div className="mb-1 uppercase tracking-[0.16em] text-[#777]">Legend</div>
            {Object.entries(PROV_COLOR).map(([k, c]) => <div key={k} className="flex items-center gap-2"><span className="h-1.5 w-5 rounded" style={{ background: c }} />{k === "manual" ? "manually set" : k}</div>)}
            <div className="mt-1">Faded = not verified yet</div>
          </div>
        </aside>

        <main className="relative min-w-0 flex-1 bg-[#f4f2ee]">
          <svg ref={svgRef} className={clsx("h-full w-full touch-none select-none", tool === "select" ? "cursor-default" : "cursor-crosshair")}
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onWheel={onWheel}>
            {bg && showBg && <image href={bg.url} x={0} y={0} width={bg.w} height={bg.h} opacity={bgOpacity} preserveAspectRatio="none" style={{ pointerEvents: "none" }} />}
            {plan.rooms.map((r) => {
              const c = centroid(r.polygon);
              return (
                <g key={r.id}>
                  <polygon data-kind="room" data-id={r.id} points={r.polygon.map((p) => p.join(",")).join(" ")}
                    fill={sel?.kind === "room" && sel.id === r.id ? "#c9a87655" : "#c9a8761a"} stroke="#c9a876" strokeWidth={lw} strokeDasharray={r.verified ? undefined : `${lw * 4} ${lw * 3}`} />
                  <text x={c[0]} y={c[1]} fontSize={px * 13} textAnchor="middle" fill="#5a4a30" style={{ pointerEvents: "none" }}>{r.name}</text>
                  <text x={c[0]} y={c[1] + px * 16} fontSize={px * 11} textAnchor="middle" fill="#8a7a60" style={{ pointerEvents: "none" }}>{polyArea(r.polygon).toFixed(1)} m²</text>
                </g>
              );
            })}
            {plan.walls.map((w) => {
              const selected = sel?.kind === "wall" && sel.id === w.id;
              const mid = pointAlong(w, wallLength(w) / 2);
              return (
                <g key={w.id}>
                  <line data-kind="wall" data-id={w.id} x1={w.start[0]} y1={w.start[1]} x2={w.end[0]} y2={w.end[1]} strokeWidth={Math.max(w.thickness, lw * 4)}
                    stroke={selected ? "#23221f" : PROV_COLOR[w.provenance]} strokeOpacity={w.verified ? 0.95 : 0.55} strokeLinecap="square" style={{ cursor: tool === "select" ? "move" : undefined }} />
                  {(selected || !w.verified) && <text x={mid[0]} y={mid[1] - w.thickness - px * 6} fontSize={px * 11} textAnchor="middle" fill={w.verified ? "#23221f" : "#9a6a2a"} style={{ pointerEvents: "none" }}>{wallLength(w).toFixed(2)} m{w.verified ? "" : " ?"}</text>}
                </g>
              );
            })}
            {plan.openings.map((o) => {
              const w = plan.walls.find((x) => x.id === o.wall_id);
              if (!w) return null;
              const a = pointAlong(w, o.offset - o.width / 2), b = pointAlong(w, o.offset + o.width / 2);
              const selected = sel?.kind === "opening" && sel.id === o.id;
              return <line key={o.id} data-kind="opening" data-id={o.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={w.thickness * 1.3}
                stroke={selected ? "#23221f" : OPEN_COLOR[o.type]} strokeOpacity={o.verified ? 1 : 0.6} style={{ cursor: "ew-resize" }} />;
            })}
            {selWall && canEdit && (["start", "end"] as const).map((en) => (
              <circle key={en} data-kind="handle" data-id={selWall.id} data-end={en} cx={selWall[en][0]} cy={selWall[en][1]} r={px * 7} fill="#fff" stroke="#23221f" strokeWidth={px * 2} style={{ cursor: "grab" }} />
            ))}
            {draft && hover && <line x1={draft[0]} y1={draft[1]} x2={hover[0]} y2={hover[1]} stroke={tool === "calibrate" ? "#e0685a" : "#23221f"} strokeWidth={tool === "calibrate" ? px * 2 : 0.12} strokeDasharray={tool === "calibrate" ? `${px * 6} ${px * 4}` : undefined} opacity={0.6} style={{ pointerEvents: "none" }} />}
            {draft && hover && <text x={(draft[0] + hover[0]) / 2} y={(draft[1] + hover[1]) / 2 - px * 8} fontSize={px * 12} textAnchor="middle" fill="#23221f" style={{ pointerEvents: "none" }}>{dist(draft, hover).toFixed(2)} m</text>}
          </svg>
          <div className="absolute bottom-3 right-3 flex gap-1 rounded border border-studio-line bg-studio-2/95 p-1 text-xs">
            <button className="rounded px-2 py-1 hover:bg-studio-3" onClick={() => setVB(initialVB)}>Fit</button>
            <button className="rounded px-2 py-1 hover:bg-studio-3 disabled:text-[#555]" disabled={undoCount === 0} onClick={undo}>Undo</button>
          </div>
          {err && <div className="absolute left-3 top-3 max-w-lg rounded bg-[#5a2a22] px-3 py-2 text-xs">{err} <button onClick={() => setErr(null)} className="ml-2 underline">dismiss</button></div>}
        </main>

        <aside className="w-80 shrink-0 overflow-y-auto border-l border-studio-line bg-studio-2 text-xs">
          <Panel title="Review">
            <div className="text-sm text-white">{unverified === 0 ? "Everything verified" : `${unverified} element${unverified === 1 ? "" : "s"} not verified yet`}</div>
            <div className="mt-1 text-[#999]">{plan.walls.length} walls · {plan.openings.filter((o) => o.type === "door").length} doors · {plan.openings.filter((o) => o.type === "window").length} windows · {plan.rooms.length} rooms</div>
            {rev.stats && "reconstruction" in rev.stats && <p className="mt-2 text-[10px] text-[#777]">Detected automatically from the blueprint. Heights of walls, doors and windows are assumed (not on a plan view). Check every element before presenting dimensions to a client.</p>}
            {canEdit && <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={unverified === 0} onClick={() => setPlan((p) => { p.walls.forEach((w) => (w.verified = true)); p.openings.forEach((o) => (o.verified = true)); p.rooms.forEach((r) => (r.verified = true)); })}
                className="rounded bg-studio-3 px-2 py-1 disabled:text-[#555]">Mark all verified</button>
              <button disabled={busy === "rooms"} onClick={detectRooms} className="rounded bg-studio-3 px-2 py-1">{busy === "rooms" ? "Detecting…" : "Re-detect rooms from walls"}</button>
            </div>}
          </Panel>
          <Panel title="Selection">
            {!sel && <p className="text-[#777]">Select a wall, opening or room.</p>}
            {selWall && <WallPanel w={selWall} plan={plan} canEdit={canEdit} update={(fn) => setPlan((p) => { const w = p.walls.find((x) => x.id === selWall.id)!; fn(w); clampOpenings(p, w.id); })} onDelete={() => remove(sel!)} />}
            {selOpening && <OpeningPanel o={selOpening} wall={plan.walls.find((w) => w.id === selOpening.wall_id)!} canEdit={canEdit} update={(fn) => setPlan((p) => fn(p.openings.find((x) => x.id === selOpening.id)!))} onDelete={() => remove(sel!)} />}
            {selRoom && (
              <div className="space-y-2">
                <Badges p={selRoom.provenance} v={selRoom.verified} />
                <label className="block"><span className="text-[#999]">Name</span>
                  <input disabled={!canEdit} value={selRoom.name} onChange={(e) => setPlan((p) => { const r = p.rooms.find((x) => x.id === selRoom.id)!; r.name = e.target.value.slice(0, 100); r.verified = true; })} className="mt-1 w-full rounded border border-studio-line bg-studio px-2 py-1" /></label>
                <div className="text-[#999]">Area {polyArea(selRoom.polygon).toFixed(2)} m²</div>
                <Num label="Ceiling height (m)" value={selRoom.ceiling_height ?? plan.default_wall_height} disabled={!canEdit} onChange={(v) => setPlan((p) => { const r = p.rooms.find((x) => x.id === selRoom.id)!; r.ceiling_height = v; r.verified = true; })} />
                {canEdit && <Actions verified={selRoom.verified} onVerify={() => setPlan((p) => { p.rooms.find((x) => x.id === selRoom.id)!.verified = true; })} onDelete={() => remove(sel!)} />}
              </div>
            )}
          </Panel>
          <Panel title="Defaults">
            <Num label="Default wall height (m)" value={plan.default_wall_height} disabled={!canEdit} onChange={(v) => setPlan((p) => { p.default_wall_height = v; p.default_wall_height_provenance = "manual"; })} />
            <div className="mt-1 text-[10px] text-[#777]">{plan.default_wall_height_provenance === "manual" ? "Set by you" : "Assumed value, not read from the drawing"}</div>
          </Panel>
          {dirty && <p className="px-4 py-3 text-[#c9a876]">Unsaved changes. Saving creates a new revision and rebuilds the 3D model; this revision stays unchanged.</p>}
        </aside>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="border-b border-studio-line px-4 py-4"><div className="mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-[#777]">{title}</div>{children}</section>;
}

function Badges({ p, v }: { p: string; v: boolean }) {
  return (
    <div className="flex gap-1">
      <span className="rounded border px-1.5 text-[10px]" style={{ borderColor: PROV_COLOR[p], color: PROV_COLOR[p] }}>{p === "manual" ? "set manually" : p}</span>
      <span className={clsx("rounded border px-1.5 text-[10px]", v ? "border-[#4caf7a] text-[#a8d0a8]" : "border-dashed border-[#555] text-[#888]")}>{v ? "verified" : "unverified"}</span>
    </div>
  );
}

function Num({ label, value, onChange, disabled }: { label: string; value: number; onChange(v: number): void; disabled?: boolean }) {
  const [text, setText] = useState(value.toFixed(3));
  const [shown, setShown] = useState(value);
  if (shown !== value) { setShown(value); setText(value.toFixed(3)); }
  return (
    <label className="flex items-center justify-between gap-2 py-0.5">
      <span className="text-[#999]">{label}</span>
      <input type="number" step={0.01} value={text} disabled={disabled}
        onChange={(e) => { setText(e.target.value); const v = parseFloat(e.target.value); if (v > 0) { setShown(v); onChange(v); } }}
        className="w-24 rounded border border-studio-line bg-studio px-2 py-1 text-right tabular text-white disabled:text-[#888]" />
    </label>
  );
}

function Actions({ verified, onVerify, onDelete }: { verified: boolean; onVerify(): void; onDelete(): void }) {
  return (
    <div className="flex gap-2 pt-1">
      {!verified && <button onClick={onVerify} className="rounded bg-studio-3 px-2 py-1 text-[#a8d0a8]">Mark verified</button>}
      <button onClick={onDelete} className="rounded px-2 py-1 text-[#e0a090] hover:bg-studio-3">Delete</button>
    </div>
  );
}

function WallPanel({ w, plan, canEdit, update, onDelete }: { w: Wall; plan: FloorPlan; canEdit: boolean; update(fn: (w: Wall) => void): void; onDelete(): void }) {
  const L = wallLength(w);
  const mark = (fn: (w: Wall) => void) => update((x) => { fn(x); x.provenance = "manual"; x.verified = true; });
  return (
    <div className="space-y-1">
      <div className="mb-1 flex items-center justify-between"><span className="text-sm text-white">Wall {w.id}</span><Badges p={w.provenance} v={w.verified} /></div>
      {w.confidence != null && <div className="text-[10px] text-[#777]">Detection confidence {(w.confidence * 100).toFixed(0)}%</div>}
      <Num label="Length (m)" value={L} disabled={!canEdit} onChange={(v) => mark((x) => { x.end = [x.start[0] + ((x.end[0] - x.start[0]) * v) / L, x.start[1] + ((x.end[1] - x.start[1]) * v) / L]; })} />
      <Num label="Thickness (m)" value={w.thickness} disabled={!canEdit} onChange={(v) => mark((x) => { x.thickness = Math.min(Math.max(v, 0.02), 1.5); })} />
      <Num label="Height (m)" value={w.height ?? plan.default_wall_height} disabled={!canEdit} onChange={(v) => mark((x) => { x.height = v; })} />
      <p className="text-[10px] text-[#777]">Drag the wall to move it (connected walls follow) or drag its end handles. Typing a length moves only this wall&apos;s end point.</p>
      {canEdit && <Actions verified={w.verified} onVerify={() => update((x) => { x.verified = true; })} onDelete={onDelete} />}
    </div>
  );
}

function OpeningPanel({ o, wall, canEdit, update, onDelete }: { o: Opening; wall: Wall; canEdit: boolean; update(fn: (o: Opening) => void): void; onDelete(): void }) {
  const L = wallLength(wall);
  const mark = (fn: (o: Opening) => void) => update((x) => { fn(x); x.provenance = "manual"; x.verified = true; x.offset = Math.min(Math.max(x.offset, x.width / 2), L - x.width / 2); });
  return (
    <div className="space-y-1">
      <div className="mb-1 flex items-center justify-between"><span className="text-sm capitalize text-white">{o.type} {o.id}</span><Badges p={o.provenance} v={o.verified} /></div>
      {o.confidence != null && <div className="text-[10px] text-[#777]">Type detection confidence {(o.confidence * 100).toFixed(0)}%</div>}
      <label className="flex items-center justify-between py-0.5"><span className="text-[#999]">Type</span>
        <select disabled={!canEdit} value={o.type} onChange={(e) => mark((x) => { x.type = e.target.value as Opening["type"]; if (x.type === "window" && !x.sill_height) { x.sill_height = 0.9; x.height = Math.min(x.height, 1.5); } if (x.type !== "window") x.sill_height = 0; })} className="w-24 rounded border border-studio-line bg-studio px-1 py-1">
          <option value="door">Door</option><option value="window">Window</option><option value="opening">Opening</option>
        </select></label>
      <Num label="Width (m)" value={o.width} disabled={!canEdit} onChange={(v) => mark((x) => { x.width = Math.min(v, L - 0.02); })} />
      <Num label="Height (m)" value={o.height} disabled={!canEdit} onChange={(v) => mark((x) => { x.height = v; })} />
      {o.type === "window" && <Num label="Sill height (m)" value={o.sill_height} disabled={!canEdit} onChange={(v) => mark((x) => { x.sill_height = v; })} />}
      <Num label="Position along wall (m)" value={o.offset} disabled={!canEdit} onChange={(v) => mark((x) => { x.offset = v; })} />
      {canEdit && <Actions verified={o.verified} onVerify={() => update((x) => { x.verified = true; })} onDelete={onDelete} />}
    </div>
  );
}

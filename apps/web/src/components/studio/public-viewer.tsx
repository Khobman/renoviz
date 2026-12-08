"use client";
import clsx from "clsx";
import { useCallback, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { readableOn } from "@/lib/format";
import type { PublicPresentation } from "@/lib/types";
import { roomCentroid, roomViews } from "./cameras";
import type { Group } from "./model-groups";
import { Viewport, type Nav, type ViewportApi } from "./viewport";

type Model = PublicPresentation["models"][number];

/** Read-only 3D viewer for client presentations: orbit, room views, first-person walk. No editing. */
export function PublicViewer({ model, data, accent }: { model: Model; data: PublicPresentation; accent: string }) {
  const library = useMemo(() => Object.fromEntries(data.materials.map((m) => [m.key, m])), [data.materials]);
  const catalog = useMemo(() => Object.fromEntries(data.furniture.map((c) => [c.key, c])), [data.furniture]);
  const [nav, setNav] = useState<Nav>("orbit");
  const [locked, setLocked] = useState(false);
  const [bounds, setBounds] = useState<THREE.Box3 | null>(null);
  const [loaded, setLoaded] = useState(false);
  const apiRef = useRef<ViewportApi>(null);
  const onGroups = useCallback((g: Group[]) => setLoaded(g.length > 0), []);
  const onBounds = useCallback((b: THREE.Box3) => setBounds(b), []);
  const hidden = useMemo(() => new Set<string>(), []);
  const noop = useCallback(() => {}, []);
  const walkStart = useMemo(() => {
    const room = model.floorplan?.rooms[0];
    if (room) { const [x, z] = roomCentroid(room.polygon); return new THREE.Vector3(x, 0, z); }
    if (bounds) { const c = bounds.getCenter(new THREE.Vector3()); return new THREE.Vector3(c.x, bounds.min.y, c.z); }
    return null;
  }, [model.floorplan, bounds]);
  const views = [...roomViews(model.floorplan), ...(model.scene.cameras ?? [])];

  return (
    <div className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-xl bg-[#1b1b1b]">
      <Viewport url={model.file_url} mode="presentation" nav={nav} scene={model.scene} library={library} selected={null} hidden={hidden}
        floorplan={model.floorplan} onGroups={onGroups} onSelect={noop} onBounds={onBounds} bounds={bounds} walkStart={walkStart} apiRef={apiRef}
        onLockChange={setLocked} catalog={catalog} canEdit={false} onMoveFurniture={noop} />
      {!loaded && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-[#999]">Loading 3D model…</div>}
      {nav === "walk" && !locked && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
          <button id="walk-lock" className="rounded-lg bg-white px-6 py-4 text-center text-sm text-[#222] shadow-xl">
            <div className="font-display text-2xl">Click to walk through</div>
            <div className="mt-1 text-xs text-[#555]">Mouse to look · W A S D or arrow keys to move · Esc to stop</div>
          </button>
        </div>
      )}
      {nav === "walk" && locked && <div className="pointer-events-none absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/80" />}
      <div className="absolute bottom-3 left-1/2 flex max-w-[95%] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-lg bg-black/70 p-1 text-xs text-white backdrop-blur">
        <Btn active={nav === "orbit"} accent={accent} onClick={() => setNav("orbit")}>Overview</Btn>
        <Btn active={nav === "walk"} accent={accent} onClick={() => setNav("walk")}>Walk through</Btn>
        {nav === "orbit" && <>
          <span className="mx-1 h-4 w-px bg-white/20" />
          <Btn onClick={() => apiRef.current?.frame()}>Reset view</Btn>
          {views.map((v) => <Btn key={v.name} onClick={() => apiRef.current?.setPose(v)}>{v.name}</Btn>)}
        </>}
      </div>
      <div className="pointer-events-none absolute left-3 top-3 rounded bg-black/60 px-2 py-1 text-[11px] text-white/80">Drag to rotate · scroll to zoom</div>
    </div>
  );
}

function Btn({ active, accent, children, onClick }: { active?: boolean; accent?: string; children: React.ReactNode; onClick(): void }) {
  return <button onClick={onClick} className={clsx("rounded px-3 py-1.5", !active && "hover:bg-white/10")} style={active ? { background: accent, color: readableOn(accent ?? "#fff") } : undefined}>{children}</button>;
}


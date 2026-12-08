"use client";
import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useCan } from "@/components/session";
import { api, fileUrl, useApi } from "@/lib/api";
import { SOURCE_LABEL, humanize, timeAgo } from "@/lib/format";
import type { CameraPreset, FloorPlan, Material, Model3D, ModelRevision, SceneState } from "@/lib/types";
import { ROLE_DEFAULT } from "./materials";
import type { Group } from "./model-groups";
import { Viewport, type Mode, type Nav, type ViewportApi } from "./viewport";

const ROLE_ORDER = ["wall", "floor", "ceiling", "door", "window", "object"] as const;
const ROLE_LABEL: Record<string, string> = { wall: "Walls", floor: "Floors", ceiling: "Ceilings", door: "Doors", window: "Windows", object: "Objects" };
const PROV_STYLE: Record<string, string> = {
  sample: "border-[#7a6a3a] text-[#e2c98a]", detected: "border-[#3a5a7a] text-[#9cc3e8]", inferred: "border-dashed border-[#7a5a3a] text-[#e0b48a]", manual: "border-[#4a6a4a] text-[#a8d0a8]",
};

function centroid(poly: [number, number][]) {
  return [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
}
function area(poly: [number, number][]) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; s += x1 * y2 - x2 * y1; }
  return Math.abs(s) / 2;
}

export function Studio({ rev }: { rev: ModelRevision }) {
  const router = useRouter();
  const canEdit = useCan("designer");
  const { data: model } = useApi<Model3D>(`/models/${rev.model_id}`);
  const { data: materials } = useApi<Material[]>("/materials");
  const library = useMemo(() => Object.fromEntries((materials ?? []).map((m) => [m.key, m])), [materials]);

  const [mode, setMode] = useState<Mode>("presentation");
  const [nav, setNav] = useState<Nav>("orbit");
  const [locked, setLocked] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [bounds, setBounds] = useState<THREE.Box3 | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [scene, setScene] = useState<SceneState>(() => structuredClone(rev.scene ?? {}));
  const [plan, setPlan] = useState<FloorPlan | null>(() => (rev.floorplan ? structuredClone(rev.floorplan) : null));
  const [saveOpen, setSaveOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const apiRef = useRef<ViewportApi>(null);

  const sceneDirty = JSON.stringify(scene) !== JSON.stringify(rev.scene ?? {});
  const planDirty = JSON.stringify(plan) !== JSON.stringify(rev.floorplan);
  const dirty = sceneDirty || planDirty;
  const onGroups = useCallback((g: Group[]) => setGroups(g), []);
  const onBounds = useCallback((b: THREE.Box3) => setBounds(b), []);

  const walkStart = useMemo(() => {
    const room = rev.floorplan?.rooms[0];
    if (room) { const [x, z] = centroid(room.polygon); return new THREE.Vector3(x, 0, z); }
    if (bounds) { const c = bounds.getCenter(new THREE.Vector3()); return new THREE.Vector3(c.x, bounds.min.y, c.z); }
    return null;
  }, [rev.floorplan, bounds]);

  const selGroup = groups.find((g) => g.key === selected) ?? null;

  function assign(keys: string[], materialKey: string | null) {
    setScene((s) => {
      const m = { ...(s.materials ?? {}) };
      for (const k of keys) { if (materialKey) m[k] = materialKey; else delete m[k]; }
      return { ...s, materials: m };
    });
  }

  async function save(description: string) {
    setBusy(true); setErr(null);
    try {
      const r = await api<ModelRevision>(`/model-revisions/${rev.id}/revisions`, { method: "POST", json: { description, scene, ...(planDirty ? { floorplan: plan } : {}) } });
      router.push(`/studio/${r.id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  function snapshot() {
    const url = apiRef.current?.snapshot();
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = `${model?.name ?? "model"}-v${rev.version_number}-viewport.png`;
    a.click();
  }

  return (
    <div className="flex h-screen flex-col bg-studio text-[#e8e6e1]">
      {/* top bar */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-studio-line px-4 text-sm">
        <Link href="/projects" onClick={(e) => { e.preventDefault(); if (history.length > 1) history.back(); else router.push("/"); }} className="text-[#999] hover:text-white">← Back</Link>
        <span className="font-display text-lg">{model?.name ?? "…"}</span>
        <select value={rev.id} onChange={(e) => router.push(`/studio/${e.target.value}`)} className="rounded border border-studio-line bg-studio-2 px-2 py-1 text-xs" aria-label="Model revision">
          {model?.revisions.map((r) => <option key={r.id} value={r.id}>v{r.version_number} · {r.description ?? r.status}</option>)}
        </select>
        <span className={clsx("rounded border px-2 py-0.5 text-[11px]", rev.source === "sample" ? "border-[#7a6a3a] bg-[#2a2518] text-[#e2c98a]" : "border-studio-line text-[#aaa]")}>{SOURCE_LABEL[rev.source]}</span>
        {rev.blueprint_label && <span className="text-[11px] text-[#aaa]">from {rev.blueprint_label}</span>}
        <div className="ml-auto flex items-center gap-1 rounded-md bg-studio-2 p-0.5 text-xs">
          {(["architectural", "presentation"] as Mode[]).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={clsx("rounded px-3 py-1", mode === m ? "bg-[#e8e6e1] text-studio" : "text-[#aaa] hover:text-white")}>{humanize(m)}</button>
          ))}
        </div>
        {rev.floorplan && <Link href={`/plan/${rev.id}`} className="rounded-md px-3 py-1.5 text-xs text-[#bbb] hover:bg-studio-3">Edit floor plan</Link>}
        {canEdit && (
          <button disabled={!dirty} onClick={() => setSaveOpen(true)} className="rounded-md bg-[#c9a876] px-3 py-1.5 text-xs font-medium text-studio disabled:bg-studio-3 disabled:text-[#666]">
            {dirty ? "Save as new revision" : "No changes"}
          </button>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* hierarchy */}
        <aside className="w-60 shrink-0 overflow-y-auto border-r border-studio-line bg-studio-2 text-xs">
          <div className="px-3 pb-2 pt-3 text-[10px] font-medium uppercase tracking-[0.16em] text-[#777]">Scene</div>
          {ROLE_ORDER.map((role) => {
            const gs = groups.filter((g) => g.role === role);
            if (!gs.length) return null;
            const allHidden = gs.every((g) => hidden.has(g.key));
            return (
              <div key={role} className="mb-2">
                <div className="flex items-center justify-between px-3 py-1 text-[#bbb]">
                  <span>{ROLE_LABEL[role]} <span className="text-[#666]">{gs.length}</span></span>
                  <button className="text-[#777] hover:text-white" onClick={() => setHidden((h) => { const n = new Set(h); gs.forEach((g) => (allHidden ? n.delete(g.key) : n.add(g.key))); return n; })}>{allHidden ? "show" : "hide"}</button>
                </div>
                {gs.map((g) => (
                  <div key={g.key} className={clsx("group flex items-center justify-between px-3 py-1 pl-5", selected === g.key ? "bg-[#c9a876]/20 text-white" : "text-[#999] hover:bg-studio-3")}>
                    <button className="min-w-0 flex-1 truncate text-left" onClick={() => setSelected(g.key)}>{g.label}</button>
                    <button className={clsx("ml-2 text-[10px]", hidden.has(g.key) ? "text-[#c9a876]" : "text-[#555] opacity-0 group-hover:opacity-100")}
                      onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}>{hidden.has(g.key) ? "hidden" : "hide"}</button>
                  </div>
                ))}
              </div>
            );
          })}
          {role_ceiling_note(groups, nav)}
          <div className="border-t border-studio-line px-3 py-3 text-[11px] text-[#777]">
            {rev.stats.triangles?.toLocaleString()} triangles · {rev.stats.meshes} meshes
            {rev.file && <> · <a href={fileUrl(rev.file.id, true)} className="underline">GLB</a></>}
          </div>
        </aside>

        {/* viewport */}
        <main className="relative min-w-0 flex-1">
          <Viewport url={rev.file ? fileUrl(rev.file.id) : ""} mode={mode} nav={nav} scene={scene} library={library} selected={selected} hidden={hidden}
            floorplan={rev.floorplan} onGroups={onGroups} onSelect={setSelected} onBounds={onBounds} bounds={bounds} walkStart={walkStart} apiRef={apiRef} onLockChange={setLocked} />
          {groups.length === 0 && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#888]">Loading model…</div>}
          {nav === "walk" && !locked && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <button id="walk-lock" className="rounded-lg bg-[#e8e6e1] px-6 py-4 text-center text-sm text-studio shadow-xl">
                <div className="font-display text-2xl">Click to walk through</div>
                <div className="mt-1 text-xs text-[#555]">Mouse to look · WASD or arrows to move · Shift to walk faster · Esc to release</div>
              </button>
            </div>
          )}
          {nav === "walk" && locked && <div className="pointer-events-none absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/80" />}
          {/* toolbar */}
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-studio-line bg-studio-2/95 p-1 text-xs shadow-xl backdrop-blur">
            <ToolBtn active={nav === "orbit"} onClick={() => setNav("orbit")}>Orbit</ToolBtn>
            <ToolBtn active={nav === "walk"} onClick={() => { setSelected(null); setNav("walk"); }}>Walk</ToolBtn>
            <span className="mx-1 h-4 w-px bg-studio-line" />
            <ToolBtn disabled={nav !== "orbit"} onClick={() => apiRef.current?.frame()}>Fit</ToolBtn>
            <ToolBtn disabled={nav !== "orbit"} onClick={() => apiRef.current?.topView()}>Top</ToolBtn>
            <ToolBtn onClick={snapshot} title="Downloads what the viewport shows now. This is not a photorealistic render.">Snapshot</ToolBtn>
          </div>
          {err && <div className="absolute left-4 top-4 max-w-md rounded bg-[#5a2a22] px-3 py-2 text-xs">{err}</div>}
        </main>

        {/* properties */}
        <aside className="w-80 shrink-0 overflow-y-auto border-l border-studio-line bg-studio-2 text-xs">
          {selGroup ? (
            <Section title="Selection">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm text-white">{ROLE_LABEL[selGroup.role].replace(/s$/, "")} · {selGroup.label}</span>
                <button className="text-[#777] hover:text-white" onClick={() => setSelected(null)}>clear</button>
              </div>
              <ElementProps group={selGroup} plan={plan} setPlan={setPlan} canEdit={canEdit} />
            </Section>
          ) : (
            <Section title="Selection"><p className="text-[#777]">Click an element in the viewport or the scene list.</p></Section>
          )}
          {selGroup && mode === "presentation" && (
            <Section title="Material">
              <MaterialPicker group={selGroup} groups={groups} scene={scene} materials={materials ?? []} onAssign={assign} canEdit={canEdit} />
            </Section>
          )}
          {selGroup && mode === "architectural" && <Section title="Material"><p className="text-[#777]">Switch to Presentation mode to edit materials. Architectural mode shows neutral geometry.</p></Section>}
          {mode === "presentation" && <LightingPanel scene={scene} setScene={setScene} />}
          <CamerasPanel scene={scene} setScene={setScene} apiRef={apiRef} nav={nav} canEdit={canEdit} />
          <Section title="Revision">
            <dl className="space-y-1 text-[#aaa]">
              <div>v{rev.version_number} · {humanize(rev.status)} · {rev.author_name ?? "unknown"} · {timeAgo(rev.created_at)}</div>
              {rev.description && <div className="text-[#ccc]">{rev.description}</div>}
              {rev.parent_revision_id && <div>Based on v{model?.revisions.find((r) => r.id === rev.parent_revision_id)?.version_number}</div>}
            </dl>
            {dirty && <p className="mt-2 text-[#c9a876]">Unsaved changes{planDirty ? " (geometry changes appear after saving: the model is rebuilt from the floor plan)" : ""}. Saving creates v{(model?.revisions[0]?.version_number ?? rev.version_number) + 1}; this revision stays unchanged.</p>}
          </Section>
        </aside>
      </div>
      {saveOpen && <SaveDialog busy={busy} onCancel={() => setSaveOpen(false)} onSave={save} planDirty={planDirty} />}
    </div>
  );
}

function role_ceiling_note(groups: Group[], nav: Nav) {
  if (nav !== "orbit" || !groups.some((g) => g.role === "ceiling")) return null;
  return <p className="px-3 pb-2 text-[11px] text-[#666]">Ceilings are cut away in orbit view and shown in walk mode.</p>;
}

function ToolBtn({ active, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return <button {...p} className={clsx("rounded px-3 py-1.5 disabled:text-[#555]", active ? "bg-[#e8e6e1] text-studio" : "text-[#bbb] hover:bg-studio-3")}>{children}</button>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-studio-line px-4 py-4">
      <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-[#777]">{title}</div>
      {children}
    </section>
  );
}

function Prov({ p, verified }: { p: string; verified: boolean }) {
  return (
    <span className="inline-flex gap-1">
      <span className={clsx("rounded border px-1.5 text-[10px]", PROV_STYLE[p])}>{p === "sample" ? "sample data" : p}</span>
      <span className={clsx("rounded border px-1.5 text-[10px]", verified ? "border-[#4a6a4a] text-[#a8d0a8]" : "border-dashed border-[#555] text-[#888]")}>{verified ? "verified" : "unverified"}</span>
    </span>
  );
}

function NumField({ label, value, onChange, disabled, step = 0.01 }: { label: string; value: number; onChange(v: number): void; disabled?: boolean; step?: number }) {
  return (
    <label className="flex items-center justify-between gap-2 py-0.5">
      <span className="text-[#999]">{label}</span>
      <input type="number" step={step} value={Number(value.toFixed(3))} disabled={disabled} onChange={(e) => { const v = parseFloat(e.target.value); if (!isNaN(v)) onChange(v); }}
        className="w-24 rounded border border-studio-line bg-studio px-2 py-1 text-right tabular text-white disabled:text-[#888]" />
    </label>
  );
}

function ElementProps({ group, plan, setPlan, canEdit }: { group: Group; plan: FloorPlan | null; setPlan(p: FloorPlan): void; canEdit: boolean }) {
  if (!plan || group.role === "object") return <p className="text-[#888]">{group.meshes.length} mesh{group.meshes.length > 1 ? "es" : ""}. Imported geometry has no architectural metadata.</p>;
  const edit = (fn: (p: FloorPlan) => void) => { const n = structuredClone(plan); fn(n); setPlan(n); };
  if (group.role === "wall") {
    const w = plan.walls.find((x) => x.id === group.elementId);
    if (!w) return null;
    const i = plan.walls.indexOf(w);
    const len = Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]);
    const setW = (patch: Partial<typeof w>) => edit((p) => Object.assign(p.walls[i], patch, { provenance: "manual", verified: true }));
    return (
      <div className="space-y-1">
        <Prov p={w.provenance} verified={w.verified} />
        <NumField label="Length (m)" value={len} disabled={!canEdit} onChange={(v) => {
          const k = v / len; setW({ end: [w.start[0] + (w.end[0] - w.start[0]) * k, w.start[1] + (w.end[1] - w.start[1]) * k] });
        }} />
        <NumField label="Thickness (m)" value={w.thickness} disabled={!canEdit} onChange={(v) => setW({ thickness: v })} />
        <NumField label="Height (m)" value={w.height ?? plan.default_wall_height} disabled={!canEdit} onChange={(v) => setW({ height: v })} />
        <p className="pt-1 text-[11px] text-[#777]">Start ({w.start.map((n) => n.toFixed(2)).join(", ")}) → end ({w.end.map((n) => n.toFixed(2)).join(", ")}). Changing length moves the end point; connected walls are not adjusted yet.</p>
        {canEdit && !w.verified && <button className="mt-1 text-[#c9a876] hover:underline" onClick={() => setW({})}>Mark as verified</button>}
      </div>
    );
  }
  if (group.role === "door" || group.role === "window") {
    const o = plan.openings.find((x) => x.id === group.elementId);
    if (!o) return null;
    const i = plan.openings.indexOf(o);
    const setO = (patch: Partial<typeof o>) => edit((p) => Object.assign(p.openings[i], patch, { provenance: "manual", verified: true }));
    return (
      <div className="space-y-1">
        <Prov p={o.provenance} verified={o.verified} />
        <div className="text-[#999]">On wall {o.wall_id}</div>
        <NumField label="Position along wall (m)" value={o.offset} disabled={!canEdit} onChange={(v) => setO({ offset: v })} />
        <NumField label="Width (m)" value={o.width} disabled={!canEdit} onChange={(v) => setO({ width: v })} />
        <NumField label="Height (m)" value={o.height} disabled={!canEdit} onChange={(v) => setO({ height: v })} />
        {o.type === "window" && <NumField label="Sill height (m)" value={o.sill_height} disabled={!canEdit} onChange={(v) => setO({ sill_height: v })} />}
      </div>
    );
  }
  const r = plan.rooms.find((x) => x.id === group.elementId);
  if (!r) return null;
  const i = plan.rooms.indexOf(r);
  return (
    <div className="space-y-1">
      <Prov p={r.provenance} verified={r.verified} />
      <div className="text-sm text-white">{r.name}</div>
      <div className="text-[#999]">Floor area {area(r.polygon).toFixed(1)} m²</div>
      <NumField label="Ceiling height (m)" value={r.ceiling_height ?? plan.default_wall_height} disabled={!canEdit}
        onChange={(v) => edit((p) => Object.assign(p.rooms[i], { ceiling_height: v, provenance: "manual", verified: true }))} />
      <NumField label="Default wall height (m)" value={plan.default_wall_height} disabled={!canEdit}
        onChange={(v) => edit((p) => { p.default_wall_height = v; p.default_wall_height_provenance = "manual"; })} />
    </div>
  );
}

function MaterialPicker({ group, groups, scene, materials, onAssign, canEdit }: { group: Group; groups: Group[]; scene: SceneState; materials: Material[]; onAssign(keys: string[], m: string | null): void; canEdit: boolean }) {
  const current = scene.materials?.[group.key];
  const fallback = ROLE_DEFAULT[group.role];
  const [cat, setCat] = useState<string>("all");
  const cats = [...new Set(materials.map((m) => m.category))];
  const shown = materials.filter((m) => cat === "all" || m.category === cat);
  const sameRole = groups.filter((g) => g.role === group.role).map((g) => g.key);
  const [scope, setScope] = useState<"one" | "role">("one");
  return (
    <div>
      <div className="mb-2 text-[#aaa]">
        Current: <span className="text-white">{current ? materials.find((m) => m.key === current)?.name : fallback ? `${materials.find((m) => m.key === fallback)?.name ?? fallback} (default)` : "Original"}</span>
      </div>
      {canEdit && (
        <div className="mb-2 flex gap-2 text-[11px]">
          <label className="flex items-center gap-1"><input type="radio" checked={scope === "one"} onChange={() => setScope("one")} /> This element</label>
          {group.role !== "object" && <label className="flex items-center gap-1"><input type="radio" checked={scope === "role"} onChange={() => setScope("role")} /> All {ROLE_LABEL[group.role].toLowerCase()} ({sameRole.length})</label>}
        </div>
      )}
      <select value={cat} onChange={(e) => setCat(e.target.value)} className="mb-2 w-full rounded border border-studio-line bg-studio px-2 py-1">
        <option value="all">All categories</option>
        {cats.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
      </select>
      <div className="grid grid-cols-4 gap-1.5">
        {shown.map((m) => (
          <button key={m.key} title={m.name} disabled={!canEdit} onClick={() => onAssign(scope === "one" ? [group.key] : sameRole, m.key)}
            className={clsx("group flex flex-col items-center gap-1 rounded p-1 hover:bg-studio-3", current === m.key && "ring-1 ring-[#c9a876]")}>
            <span className="size-10 rounded-full border border-white/10 shadow-inner" style={{ background: `radial-gradient(circle at 35% 30%, ${m.params.base_color}ee, ${m.params.base_color} 55%, #000a 120%)` }} />
            <span className="line-clamp-2 text-center text-[9px] leading-tight text-[#999] group-hover:text-white">{m.name}</span>
          </button>
        ))}
      </div>
      {canEdit && current && <button className="mt-2 text-[#999] hover:text-white" onClick={() => onAssign(scope === "one" ? [group.key] : sameRole, null)}>Reset to default</button>}
      <p className="mt-2 text-[10px] text-[#666]">Patterns are procedural placeholders. Photographic texture sets come with the Phase 4 materials work.</p>
    </div>
  );
}

function LightingPanel({ scene, setScene }: { scene: SceneState; setScene(fn: (s: SceneState) => SceneState): void }) {
  const L = scene.lighting ?? {};
  const set = (patch: Partial<NonNullable<SceneState["lighting"]>>) => setScene((s) => ({ ...s, lighting: { ...(s.lighting ?? {}), ...patch } }));
  return (
    <Section title="Lighting">
      <div className="mb-2 flex gap-1">
        {[["daylight", "Daylight"], ["golden_hour", "Golden hour"], ["evening", "Evening"]].map(([k, l]) => (
          <button key={k} onClick={() => set({ preset: k, sun_elevation: undefined })} className={clsx("flex-1 rounded px-2 py-1", (L.preset ?? "daylight") === k ? "bg-[#e8e6e1] text-studio" : "bg-studio-3 text-[#bbb]")}>{l}</button>
        ))}
      </div>
      {[["Sun height", "sun_elevation", 2, 89, L.sun_elevation ?? ((L.preset ?? "daylight") === "golden_hour" ? 12 : 45)], ["Sun direction", "sun_azimuth", 0, 359, L.sun_azimuth ?? 135], ["Exposure", "exposure", 0.3, 2.5, L.exposure ?? 1]].map(([label, key, min, max, val]) => (
        <label key={key as string} className="block py-1">
          <div className="flex justify-between text-[#999]"><span>{label}</span><span className="tabular">{Number(val).toFixed(key === "exposure" ? 2 : 0)}</span></div>
          <input type="range" min={min as number} max={max as number} step={key === "exposure" ? 0.05 : 1} value={val as number} onChange={(e) => set({ [key as string]: parseFloat(e.target.value) })} className="w-full accent-[#c9a876]" />
        </label>
      ))}
      <p className="text-[10px] text-[#666]">Golden hour and Evening add warm interior lights at each room centre.</p>
    </Section>
  );
}

function CamerasPanel({ scene, setScene, apiRef, nav, canEdit }: { scene: SceneState; setScene(fn: (s: SceneState) => SceneState): void; apiRef: React.RefObject<ViewportApi | null>; nav: Nav; canEdit: boolean }) {
  const cams = scene.cameras ?? [];
  const [name, setName] = useState("");
  return (
    <Section title="Saved cameras">
      {cams.length === 0 && <p className="mb-2 text-[#777]">No saved views yet.</p>}
      <ul className="mb-2 space-y-1">
        {cams.map((c, i) => (
          <li key={i} className="flex items-center justify-between">
            <button disabled={nav !== "orbit"} className="text-[#ccc] hover:text-white disabled:text-[#555]" onClick={() => apiRef.current?.setPose(c)}>{c.name}</button>
            {canEdit && <button className="text-[#666] hover:text-white" onClick={() => setScene((s) => ({ ...s, cameras: cams.filter((_, j) => j !== i) }))}>remove</button>}
          </li>
        ))}
      </ul>
      {canEdit && nav === "orbit" && (
        <form className="flex gap-1" onSubmit={(e) => {
          e.preventDefault();
          const pose = apiRef.current?.getPose();
          if (!pose || !name.trim()) return;
          const preset: CameraPreset = { name: name.trim(), ...pose };
          setScene((s) => ({ ...s, cameras: [...(s.cameras ?? []), preset] }));
          setName("");
        }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="View name" maxLength={60} className="min-w-0 flex-1 rounded border border-studio-line bg-studio px-2 py-1" />
          <button className="rounded bg-studio-3 px-2 py-1 hover:bg-[#333]">Save view</button>
        </form>
      )}
    </Section>
  );
}

function SaveDialog({ busy, onCancel, onSave, planDirty }: { busy: boolean; onCancel(): void; onSave(d: string): void; planDirty: boolean }) {
  const [d, setD] = useState("");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <form className="w-96 rounded-lg border border-studio-line bg-studio-2 p-5 text-sm" onSubmit={(e) => { e.preventDefault(); onSave(d.trim()); }}>
        <div className="mb-3 font-display text-2xl">Save new revision</div>
        <textarea autoFocus required value={d} onChange={(e) => setD(e.target.value)} placeholder="What changed? e.g. Darker walnut floors in living room" className="h-24 w-full rounded border border-studio-line bg-studio p-2" />
        {planDirty && <p className="mt-2 text-xs text-[#aaa]">Geometry was edited, so the 3D model will be rebuilt from the floor plan.</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="px-3 py-1.5 text-[#aaa]">Cancel</button>
          <button disabled={busy} className="rounded bg-[#c9a876] px-3 py-1.5 font-medium text-studio">{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </div>
  );
}

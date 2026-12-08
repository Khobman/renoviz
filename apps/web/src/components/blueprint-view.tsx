"use client";
import { useRef, useState } from "react";
import { fileUrl } from "@/lib/api";
import type { BlueprintRevision } from "@/lib/types";

export function previewSrc(r: BlueprintRevision): string | null {
  if (r.preview_file) return fileUrl(r.preview_file.id);
  if (r.processing.preview === "native_svg") return fileUrl(r.file.id);
  return null;
}

/** Zoom (wheel) + pan (drag) viewer for a blueprint image. */
export function ZoomImage({ src, alt }: { src: string; alt: string }) {
  const [t, setT] = useState({ s: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div className="relative h-full w-full touch-none overflow-hidden"
      onWheel={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const cx = e.clientX - r.left - r.width / 2, cy = e.clientY - r.top - r.height / 2;
        const ns = Math.min(12, Math.max(0.5, t.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
        const k = ns / t.s;
        setT({ s: ns, x: cx - (cx - t.x) * k, y: cy - (cy - t.y) * k });
      }}
      onPointerDown={(e) => { drag.current = { x: e.clientX - t.x, y: e.clientY - t.y }; setDragging(true); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => drag.current && setT({ ...t, x: e.clientX - drag.current.x, y: e.clientY - drag.current.y })}
      onPointerUp={() => { drag.current = null; setDragging(false); }}
      style={{ cursor: dragging ? "grabbing" : "grab" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} draggable={false} className="pointer-events-none absolute inset-0 m-auto max-h-full max-w-full select-none object-contain"
        style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})` }} />
      <div className="absolute bottom-3 right-3 flex gap-1 rounded-md border border-line bg-white/90 p-1 text-xs shadow-sm">
        <button className="px-2 py-1 hover:bg-paper-2" onClick={() => setT({ ...t, s: Math.min(12, t.s * 1.3) })} aria-label="Zoom in">+</button>
        <button className="px-2 py-1 hover:bg-paper-2" onClick={() => setT({ ...t, s: Math.max(0.5, t.s / 1.3) })} aria-label="Zoom out">−</button>
        <button className="px-2 py-1 hover:bg-paper-2" onClick={() => setT({ s: 1, x: 0, y: 0 })}>Fit</button>
        <span className="px-2 py-1 tabular text-mute">{Math.round(t.s * 100)}%</span>
      </div>
    </div>
  );
}

type Mode = "side" | "overlay" | "swipe";

export function CompareView({ a, b }: { a: BlueprintRevision; b: BlueprintRevision }) {
  const [mode, setMode] = useState<Mode>("side");
  const [mix, setMix] = useState(50);
  const [diff, setDiff] = useState(false);
  const sa = previewSrc(a), sb = previewSrc(b);
  if (!sa || !sb) return <p className="p-6 text-sm text-mute">Comparison needs a preview for both revisions (DXF previews are not available yet).</p>;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-white px-4 py-2 text-sm">
        {(["side", "overlay", "swipe"] as Mode[]).map((m) => (
          <button key={m} onClick={() => setMode(m)} className={`rounded px-2.5 py-1 ${mode === m ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2"}`}>
            {m === "side" ? "Side by side" : m === "overlay" ? "Overlay" : "Swipe"}
          </button>
        ))}
        {mode !== "side" && <input type="range" min={0} max={100} value={mix} onChange={(e) => setMix(+e.target.value)} className="w-48 accent-[#9a7a4f]" aria-label="Blend" />}
        {mode === "overlay" && <label className="flex items-center gap-1.5 text-ink-2"><input type="checkbox" checked={diff} onChange={(e) => setDiff(e.target.checked)} /> Highlight differences</label>}
        <span className="ml-auto text-xs text-mute">v{a.version_number} ↔ v{b.version_number}</span>
      </div>
      {mode === "side" ? (
        <div className="grid flex-1 grid-cols-2 divide-x divide-line">
          {[a, b].map((r, i) => (
            <div key={r.id} className="relative">
              <div className="absolute left-3 top-3 z-10 rounded bg-white/90 px-2 py-0.5 text-xs font-medium shadow-sm">v{r.version_number}</div>
              <ZoomImage src={i === 0 ? sa : sb} alt={`Revision ${r.version_number}`} />
            </div>
          ))}
        </div>
      ) : (
        <div className="relative flex-1 bg-white" style={diff && mode === "overlay" ? { filter: "invert(1)" } : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sa} alt="" className="absolute inset-0 h-full w-full object-contain" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sb} alt="" className="absolute inset-0 h-full w-full object-contain"
            style={mode === "overlay" ? { opacity: diff ? 1 : mix / 100, mixBlendMode: diff ? "difference" : "normal" } : { clipPath: `inset(0 0 0 ${mix}%)` }} />
          {mode === "swipe" && <div className="pointer-events-none absolute inset-y-0 w-px bg-accent" style={{ left: `${mix}%` }} />}
          {diff && mode === "overlay" && <p className="absolute bottom-3 left-3 rounded bg-black/90 px-2 py-1 text-xs text-white shadow-sm" style={{ filter: "invert(1)" }}>Only lines that differ between the two revisions are drawn. Works best when both revisions share the same page size and alignment.</p>}
        </div>
      )}
    </div>
  );
}

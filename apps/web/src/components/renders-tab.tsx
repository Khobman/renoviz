"use client";
/* eslint-disable @next/next/no-img-element -- user files served by our API; next/image adds nothing here */
import clsx from "clsx";
import Link from "next/link";
import { useState } from "react";
import { Card, Empty, Select } from "@/components/ui";
import { fileUrl, useApi } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { ProjectDocument, Render } from "@/lib/types";

export function RendersTab({ projectId }: { projectId: string }) {
  const { data: renders } = useApi<Render[]>(`/projects/${projectId}/renders`, {
    refreshInterval: (d) => (d?.some((r) => r.status === "queued" || r.status === "running") ? 4000 : 0),
  });
  const { data: docs } = useApi<ProjectDocument[]>(`/projects/${projectId}/documents`);
  const photos = docs?.filter((d) => d.doc_type === "site_photo") ?? [];
  const done = renders?.filter((r) => r.status === "done" && r.file) ?? [];
  const pending = renders?.filter((r) => r.status === "queued" || r.status === "running") ?? [];
  const [photoId, setPhotoId] = useState<string>("");
  const [renderId, setRenderId] = useState<string>("");
  const photo = photos.find((p) => p.id === photoId) ?? photos[0];
  const render = done.find((r) => r.id === renderId) ?? done.find((r) => r.engine === "blender") ?? done[0];

  if (!renders) return null;
  return (
    <div className="space-y-10">
      <section>
        <h3 className="mb-1 font-display text-2xl">Before &amp; after</h3>
        <p className="mb-4 text-sm text-mute">Compare an existing-condition photo with a render of the proposed design. Drag the handle to reveal each side.</p>
        {!photo || !render ? (
          <Empty title={!photo ? "Upload an existing-condition photo" : "No finished renders yet"}>
            {!photo ? "Add one under Documents & photos with type “Existing-condition photo”." : "Open a model in the 3D studio and use the Renders panel."}
          </Empty>
        ) : (
          <Card className="p-4">
            <div className="mb-3 grid gap-3 md:grid-cols-2">
              <label className="text-xs text-mute">Before (photo)
                <Select value={photo.id} onChange={(e) => setPhotoId(e.target.value)} className="mt-1">
                  {photos.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </Select>
              </label>
              <label className="text-xs text-mute">After (render)
                <Select value={render.id} onChange={(e) => setRenderId(e.target.value)} className="mt-1">
                  {done.map((r) => <option key={r.id} value={r.id}>{renderName(r)}</option>)}
                </Select>
              </label>
            </div>
            <BeforeAfter before={fileUrl(photo.file.id)} after={fileUrl(render.file!.id)} />
            <p className="mt-2 text-xs text-mute">The two images are shown as uploaded and rendered; they are not automatically aligned. For a good match, set the studio camera to roughly where the photo was taken.</p>
          </Card>
        )}
      </section>

      <section>
        <h3 className="mb-3 font-display text-2xl">All renders</h3>
        {pending.length > 0 && <p className="mb-3 text-sm text-mute">{pending.length} render{pending.length > 1 ? "s" : ""} in progress or waiting for a render worker.</p>}
        {renders.length === 0 ? <p className="text-sm text-mute">No renders yet. Open a model in the 3D studio and use the Renders panel.</p> : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {renders.map((r) => (
              <div key={r.id} className="overflow-hidden rounded-lg border border-line bg-white">
                <a href={r.file ? fileUrl(r.file.id) : undefined} target="_blank" className="block aspect-video bg-[#f2f0eb]">
                  {r.file ? <img src={fileUrl(r.file.id)} alt={renderName(r)} className="size-full object-cover" loading="lazy" /> :
                    <span className="flex size-full items-center justify-center text-xs text-mute">{r.status === "failed" ? `Failed: ${r.error ?? ""}` : r.status === "running" ? "Rendering…" : r.status === "cancelled" ? "Cancelled" : "Queued"}</span>}
                </a>
                <div className="px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{r.label ?? `${r.area_name} view`}</span>
                    <span className={clsx("shrink-0 rounded px-1.5 py-0.5 text-[10px]", r.engine === "blender" ? "bg-ink text-white" : "bg-[#eee] text-ink-2")}>{r.engine === "blender" ? "Photoreal" : "Preview"}</span>
                  </div>
                  <div className="mt-0.5 text-mute">
                    <Link href={`/studio/${r.model_revision_id}`} className="underline-offset-4 hover:underline">{r.model_name} v{r.version_number}</Link> · {r.width}×{r.height} · {timeAgo(r.created_at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const renderName = (r: Render) => `${r.label ?? r.area_name ?? "Render"} · ${r.model_name} v${r.version_number} · ${r.engine === "blender" ? "photoreal" : "preview"}`;

export function BeforeAfter({ before, after }: { before: string; after: string }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="relative aspect-video w-full select-none overflow-hidden rounded-lg bg-black">
      <img src={after} alt="After" className="absolute inset-0 size-full object-cover" draggable={false} />
      <img src={before} alt="Before" className="absolute inset-0 size-full object-cover" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} draggable={false} />
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${pos}%` }} />
      <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/60 px-2 py-0.5 text-xs text-white">Before</span>
      <span className="pointer-events-none absolute right-3 top-3 rounded bg-black/60 px-2 py-0.5 text-xs text-white">After</span>
      <input type="range" min={0} max={100} step={0.5} value={pos} onChange={(e) => setPos(parseFloat(e.target.value))} aria-label="Before / after position"
        className="absolute inset-0 size-full cursor-ew-resize opacity-0" />
    </div>
  );
}

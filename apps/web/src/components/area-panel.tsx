"use client";
import Link from "next/link";
import { useState } from "react";
import { api, fileUrl, useApi } from "@/lib/api";
import { SOURCE_LABEL, humanize, timeAgo } from "@/lib/format";
import type { Area, Blueprint, Model3D } from "@/lib/types";
import { BlueprintUploadDialog } from "./blueprint-upload-dialog";
import { useCan } from "./session";
import { Badge, Button, Card, Dialog, Empty, ErrorNote, Field, Input, Select, StatusBadge, Textarea } from "./ui";

export function AreaPanel({ area }: { area: Area }) {
  const canEdit = useCan("designer");
  const { data: blueprints, mutate: mutBp } = useApi<Blueprint[]>(`/areas/${area.id}/blueprints`);
  const { data: models, mutate: mutModels } = useApi<Model3D[]>(`/areas/${area.id}/models`);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [glbOpen, setGlbOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function addSample() {
    setBusy(true);
    setError(null);
    try {
      await api(`/areas/${area.id}/models/sample`, { method: "POST", json: {} });
      mutModels();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-10">
      <section>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="font-display text-2xl">Blueprints</h3>
            <p className="text-sm text-mute">Original drawings. Every upload is kept as a numbered revision.</p>
          </div>
          {canEdit && <Button size="sm" onClick={() => setUploadOpen(true)}>Upload blueprint</Button>}
        </div>
        {blueprints?.length === 0 && <Empty title="No blueprints in this area">Upload the existing plan as a PDF or image to start a revision history.</Empty>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {blueprints?.map((bp) => {
            const latest = bp.revisions[0];
            return (
              <Link key={bp.id} href={`/blueprints/${bp.id}`} className="group overflow-hidden rounded-xl border border-line bg-white hover:border-line-strong">
                <div className="aspect-[4/3] border-b border-line bg-paper-2">
                  {latest?.preview_file ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fileUrl(latest.preview_file.id)} alt="" loading="lazy" className="h-full w-full object-contain p-2 mix-blend-multiply" />
                  ) : latest?.processing.preview === "native_svg" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fileUrl(latest.file.id)} alt="" loading="lazy" className="h-full w-full object-contain p-2" />
                  ) : (
                    <div className="flex h-full items-center justify-center px-4 text-center text-xs text-mute">{latest?.processing.reason ?? "No preview"}</div>
                  )}
                </div>
                <div className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{bp.name}</span>
                    <span className="text-xs text-mute">v{latest?.version_number}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-mute">
                    <span>{humanize(bp.drawing_type)} · {bp.revisions.length} revision{bp.revisions.length === 1 ? "" : "s"}</span>
                    {latest && <StatusBadge status={latest.status} />}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="font-display text-2xl">3D models</h3>
            <p className="text-sm text-mute">Each model keeps its own revision history and links back to the blueprint revision it was built from.</p>
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={addSample} loading={busy} title="Adds a hand-made demo apartment, clearly labelled as sample geometry">Add sample model</Button>
              <Button size="sm" onClick={() => setGlbOpen(true)}>Upload GLB</Button>
            </div>
          )}
        </div>
        <ErrorNote error={error} />
        <div className="mb-3 rounded-lg border border-line bg-paper-2 px-4 py-3 text-xs text-ink-2">
          To build a model from a drawing, open a blueprint and choose <strong>Generate 3D model</strong>. Detection handles simple plans with straight, axis-aligned walls; every detected element starts unverified and the scale is estimated until you calibrate it in the floor plan editor.
        </div>
        {models?.length === 0 && <p className="text-sm text-mute">No models yet.</p>}
        <div className="space-y-3">
          {models?.map((m) => (
            <Card key={m.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium">{m.name}</div>
                  <div className="text-xs text-mute">{m.revisions.length} revision{m.revisions.length === 1 ? "" : "s"}</div>
                </div>
                <Link href={`/studio/${m.revisions[0].id}`}><Button size="sm">Open latest in 3D Studio</Button></Link>
              </div>
              <ul className="mt-3 divide-y divide-line border-t border-line">
                {m.revisions.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-8 font-medium tabular">v{r.version_number}</span>
                      <span className="truncate text-ink-2">{r.description ?? "No description"}</span>
                      <Badge tone={r.source === "sample" ? "warn" : "neutral"}>{SOURCE_LABEL[r.source] ?? r.source}</Badge>
                      {r.blueprint_label && <Badge tone="accent">from {r.blueprint_label}</Badge>}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-mute">
                      <StatusBadge status={r.status} />
                      <span>{r.author_name} · {timeAgo(r.created_at)}</span>
                      {r.floorplan && <Link href={`/plan/${r.id}`} className="text-ink underline-offset-4 hover:underline">Plan</Link>}
                      <Link href={`/studio/${r.id}`} className="text-ink underline-offset-4 hover:underline">3D</Link>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </section>

      <BlueprintUploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} areaId={area.id} onDone={() => mutBp()} />
      <GlbUploadDialog open={glbOpen} onClose={() => setGlbOpen(false)} areaId={area.id} blueprints={blueprints ?? []} onDone={() => mutModels()} />
    </div>
  );
}

function GlbUploadDialog({ open, onClose, areaId, blueprints, onDone }: { open: boolean; onClose: () => void; areaId: string; blueprints: Blueprint[]; onDone: () => void }) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (!f.get("blueprint_revision_id")) f.delete("blueprint_revision_id");
    setBusy(true);
    setError(null);
    try {
      await api(`/areas/${areaId}/models/upload`, { method: "POST", body: f });
      onDone();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Upload 3D model">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Model name"><Input name="name" required placeholder="Kitchen, proposed" /></Field>
        <Field label="GLB file" hint="Binary glTF 2.0 (.glb). Keep it under 100 MB; Draco/meshopt-compressed files load faster.">
          <Input name="file" type="file" accept=".glb,model/gltf-binary" required className="pt-2" />
        </Field>
        <Field label="Built from blueprint revision" hint="Link the model to the drawing revision it represents.">
          <Select name="blueprint_revision_id" defaultValue="">
            <option value="">Not linked</option>
            {blueprints.flatMap((bp) => bp.revisions.map((r) => <option key={r.id} value={r.id}>{bp.name} v{r.version_number}</option>))}
          </Select>
        </Field>
        <Field label="Description"><Textarea name="description" /></Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy}>Upload</Button>
        </div>
      </form>
    </Dialog>
  );
}

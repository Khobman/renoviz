"use client";
import clsx from "clsx";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { BLUEPRINT_ACCEPT } from "@/components/blueprint-upload-dialog";
import { CompareView, ZoomImage, previewSrc } from "@/components/blueprint-view";
import { useCan } from "@/components/session";
import { Badge, Button, Dialog, ErrorNote, Field, Input, Select, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { api, fileUrl, useApi } from "@/lib/api";
import { REVISION_STATUSES, SOURCE_LABEL, bytes, formatDate, humanize } from "@/lib/format";
import type { Blueprint, BlueprintRevision, Model3D } from "@/lib/types";

export default function BlueprintPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const canEdit = useCan("designer");
  const { data: bp, error, mutate } = useApi<Blueprint>(`/blueprints/${id}`);
  const [selected, setSelected] = useState<string | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (error) return <ErrorNote error={error} />;
  if (!bp) return <div className="py-20 text-center text-mute"><Spinner /></div>;
  const rev = bp.revisions.find((r) => r.id === selected) ?? bp.revisions[0];
  const comparing = compare.length === 2 ? compare.map((cid) => bp.revisions.find((r) => r.id === cid)!).sort((x, y) => x.version_number - y.version_number) : null;

  async function act(path: string, label: string, json?: unknown) {
    setBusy(label); setErr(null);
    try {
      const r = await api<BlueprintRevision>(path, { method: json === undefined ? "POST" : "PATCH", json });
      await mutate();
      setSelected(r.id);
    } catch (e) { setErr(e); } finally { setBusy(null); }
  }

  async function reconstruct(r: BlueprintRevision) {
    setBusy("recon"); setErr(null);
    try {
      const res = await api<{ model: Model3D }>(`/blueprint-revisions/${r.id}/reconstruct`, { method: "POST", json: {} });
      router.push(`/plan/${res.model.revisions[0].id}`);
    } catch (e) { setErr(e); setBusy(null); }
  }

  return (
    <div className="-mx-10 -my-10 flex h-screen flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper px-8 py-4">
        <div>
          <Link href={`/projects/${bp.project_id}`} className="text-sm text-mute hover:text-ink">← {bp.area_name}</Link>
          <h1 className="font-display text-3xl">{bp.name}</h1>
          <div className="text-xs text-mute">{humanize(bp.drawing_type)} · {bp.revisions.length} revisions · originals are never overwritten</div>
        </div>
        <div className="flex gap-2">
          {compare.length > 0 && <Button variant="ghost" onClick={() => setCompare([])}>Exit compare</Button>}
          {canEdit && <Button onClick={() => setUploadOpen(true)}>Upload new revision</Button>}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="w-80 shrink-0 overflow-y-auto border-r border-line bg-paper">
          <div className="px-5 pb-1 pt-4 text-[11px] font-medium uppercase tracking-[0.14em] text-mute">Revision history</div>
          <p className="px-5 pb-3 text-xs text-mute">Tick two revisions to compare them.</p>
          <ol>
            {bp.revisions.map((r) => (
              <li key={r.id} className={clsx("border-l-2 px-5 py-3", r.id === rev.id && !comparing ? "border-accent bg-white" : "border-transparent hover:bg-white/60")}>
                <div className="flex items-start gap-3">
                  <input type="checkbox" aria-label={`Compare v${r.version_number}`} className="mt-1 accent-[#9a7a4f]" checked={compare.includes(r.id)}
                    onChange={(e) => setCompare(e.target.checked ? [...compare.slice(-1), r.id] : compare.filter((c) => c !== r.id))} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => { setSelected(r.id); setCompare([]); }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xl">v{r.version_number}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="truncate text-sm text-ink-2">{r.description || "No description"}</div>
                    <div className="mt-0.5 text-xs text-mute">{r.author_name ?? "Unknown"} · {formatDate(r.created_at)}</div>
                    {r.origin !== "upload" && <div className="mt-1 text-xs text-accent">{r.origin === "restore" ? "Restored" : "Duplicated"} from v{bp.revisions.find((x) => x.id === r.parent_revision_id)?.version_number}</div>}
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </aside>
        <main className="checker relative min-w-0 flex-1">
          {comparing ? <CompareView a={comparing[0]} b={comparing[1]} /> : previewSrc(rev) ? <ZoomImage src={previewSrc(rev)!} alt={`${bp.name} v${rev.version_number}`} /> : (
            <div className="flex h-full items-center justify-center p-10 text-center text-sm text-mute">{rev.processing.reason ?? "No preview available"}. The original file is stored and can be downloaded.</div>
          )}
        </main>
        {!comparing && (
          <aside className="w-80 shrink-0 space-y-6 overflow-y-auto border-l border-line bg-paper p-5">
            <RevisionMeta key={rev.id} rev={rev} canEdit={canEdit} onSave={(json) => act(`/blueprint-revisions/${rev.id}`, "save", json)} saving={busy === "save"} />
            <div>
              <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-mute">Original file</div>
              <div className="text-sm">{rev.file.original_filename}</div>
              <div className="text-xs text-mute">{rev.processing.format?.toUpperCase()} · {bytes(rev.file.size_bytes)}{rev.page_count ? ` · ${rev.page_count} page${rev.page_count > 1 ? "s" : ""}` : ""}</div>
              {rev.processing.note && <div className="text-xs text-mute">{rev.processing.note}</div>}
              <a href={fileUrl(rev.file.id, true)} className="mt-2 inline-block text-sm underline underline-offset-4">Download original</a>
            </div>
            {canEdit && (
              <div className="space-y-2">
                <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-mute">Actions</div>
                <Button variant="secondary" className="w-full" loading={busy === "restore"} onClick={() => act(`/blueprint-revisions/${rev.id}/restore`, "restore")} disabled={rev.id === bp.revisions[0].id}>
                  Restore as new latest revision
                </Button>
                <Button variant="secondary" className="w-full" loading={busy === "dup"} onClick={() => act(`/blueprint-revisions/${rev.id}/duplicate`, "dup")}>Duplicate revision</Button>
                <Button className="w-full" loading={busy === "recon"} disabled={!rev.preview_file} onClick={() => reconstruct(rev)}
                  title={rev.preview_file ? "Detect walls, doors, windows and rooms automatically" : "Needs a PDF, PNG or JPG blueprint"}>Generate 3D model from v{rev.version_number}</Button>
                <p className="text-xs text-mute">Both create a new revision number. v{rev.version_number} itself is never changed.</p>
              </div>
            )}
            <div>
              <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-mute">Linked 3D models</div>
              {rev.linked_models.length === 0 ? <p className="text-xs text-mute">No model is linked to this revision yet. Use “Generate 3D model” above, or upload a GLB in the project area and link it.</p> : (
                <ul className="space-y-1.5">
                  {rev.linked_models.map((m) => (
                    <li key={m.model_revision_id}><Link href={`/studio/${m.model_revision_id}`} className="text-sm underline-offset-4 hover:underline">{m.model_name} v{m.version_number}</Link> <Badge>{SOURCE_LABEL[m.source] ?? m.source}</Badge></li>
                  ))}
                </ul>
              )}
            </div>
            <ErrorNote error={err} />
          </aside>
        )}
      </div>
      <NewRevisionDialog open={uploadOpen} onClose={() => setUploadOpen(false)} bp={bp} onDone={async (r) => { await mutate(); setSelected(r.id); }} />
    </div>
  );
}


function RevisionMeta({ rev, canEdit, onSave, saving }: { rev: BlueprintRevision; canEdit: boolean; onSave: (j: unknown) => void; saving: boolean }) {
  const [desc, setDesc] = useState(rev.description ?? "");
  const [status, setStatus] = useState(rev.status);
  const dirty = desc !== (rev.description ?? "") || status !== rev.status;
  return (
    <div className="space-y-3">
      <div className="font-display text-3xl">Revision {rev.version_number}</div>
      <Field label="Status">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} disabled={!canEdit}>
          {REVISION_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
      </Field>
      <Field label="Description"><Textarea value={desc} onChange={(e) => setDesc(e.target.value)} disabled={!canEdit} rows={3} /></Field>
      {canEdit && dirty && <Button size="sm" loading={saving} onClick={() => onSave({ description: desc || null, status })}>Save details</Button>}
      {status === "approved" && rev.status !== "approved" && <p className="text-xs text-mute">Approving marks any previously approved revision of this blueprint as superseded.</p>}
    </div>
  );
}

function NewRevisionDialog({ open, onClose, bp, onDone }: { open: boolean; onClose: () => void; bp: Blueprint; onDone: (r: BlueprintRevision) => void }) {
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr(null);
    try { const r = await api<BlueprintRevision>(`/blueprints/${bp.id}/revisions`, { method: "POST", body: f }); onDone(r); onClose(); }
    catch (x) { setErr(x); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title={`New revision of ${bp.name}`}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="File"><Input name="file" type="file" accept={BLUEPRINT_ACCEPT} required className="pt-2" /></Field>
        <Field label="Based on">
          <Select name="parent_revision_id" defaultValue={bp.revisions[0]?.id}>
            {bp.revisions.map((r) => <option key={r.id} value={r.id}>v{r.version_number} {r.description ? `· ${r.description}` : ""}</option>)}
          </Select>
        </Field>
        <Field label="What changed?"><Textarea name="description" placeholder="e.g. Removed wall between kitchen and dining" required /></Field>
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy}>Upload as v{(bp.revisions[0]?.version_number ?? 0) + 1}</Button></div>
      </form>
    </Dialog>
  );
}

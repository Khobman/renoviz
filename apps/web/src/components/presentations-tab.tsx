"use client";
/* eslint-disable @next/next/no-img-element -- user files served by our API */
import clsx from "clsx";
import { useEffect, useState } from "react";
import { useCan } from "@/components/session";
import { Badge, Button, Card, Dialog, ErrorNote, Field, Input, Textarea } from "@/components/ui";
import { api, fileUrl, useApi } from "@/lib/api";
import { formatDate, timeAgo } from "@/lib/format";
import type { Model3D, Presentation, PresentationComment, ProjectDetail, ProjectDocument, Render } from "@/lib/types";

const LINK_KEY = (id: string) => `renoviz-presentation-link-${id}`;
const linkFor = (token: string) => `${window.location.origin}/p/${token}`;

export function PresentationsTab({ p }: { p: ProjectDetail }) {
  const canEdit = useCan("designer");
  const { data, mutate } = useApi<Presentation[]>(`/projects/${p.id}/presentations`);
  const [createOpen, setCreateOpen] = useState(false);
  const [fresh, setFresh] = useState<{ id: string; url: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  function remember(pres: Presentation) {
    if (!pres.share_token) return;
    const url = linkFor(pres.share_token);
    localStorage.setItem(LINK_KEY(pres.id), url);
    setFresh({ id: pres.id, url });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="max-w-2xl text-sm text-mute">Share a branded page with your client: chosen renders, before/after comparisons and an interactive 3D walkthrough. Clients can comment and approve without an account.</p>
        {canEdit && <Button onClick={() => setCreateOpen(true)}>New client presentation</Button>}
      </div>
      {fresh && <LinkNotice url={fresh.url} onClose={() => setFresh(null)} />}
      {data?.length === 0 && <p className="text-sm text-mute">No presentations yet.</p>}
      <div className="space-y-3">
        {data?.map((x) => (
          <PresentationRow key={x.id} x={x} canEdit={canEdit} open={openId === x.id} onToggle={() => setOpenId(openId === x.id ? null : x.id)}
            onChanged={() => mutate()} onNewLink={(pres) => { remember(pres); mutate(); }} />
        ))}
      </div>
      {createOpen && <CreateDialog p={p} onClose={() => setCreateOpen(false)} onCreated={(pres) => { setCreateOpen(false); remember(pres); mutate(); }} />}
    </div>
  );
}

function LinkNotice({ url, onClose }: { url: string; onClose(): void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Card className="border-[#c9a876] p-4">
      <div className="mb-2 text-sm font-medium">Client link ready</div>
      <div className="flex gap-2">
        <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Client link" />
        <Button variant="secondary" onClick={async () => { await navigator.clipboard?.writeText(url).catch(() => {}); setCopied(true); }}>{copied ? "Copied" : "Copy"}</Button>
        <a href={url} target="_blank" rel="noreferrer" className="self-center text-sm underline-offset-4 hover:underline">Open</a>
      </div>
      <p className="mt-2 text-xs text-mute">Anyone with this link can view the presentation. For security the server keeps only a fingerprint of the link, so it can be copied again only in this browser. Use “New link” to issue a replacement (the old one stops working).</p>
      <button onClick={onClose} className="mt-1 text-xs text-mute hover:text-ink">Dismiss</button>
    </Card>
  );
}

function PresentationRow({ x, canEdit, open, onToggle, onChanged, onNewLink }: { x: Presentation; canEdit: boolean; open: boolean; onToggle(): void; onChanged(): void; onNewLink(p: Presentation): void }) {
  const [saved, setSaved] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only available after mount
  useEffect(() => setSaved(localStorage.getItem(LINK_KEY(x.id))), [x.id, open]);
  const [err, setErr] = useState<unknown>(null);
  const status = !x.is_active ? "Turned off" : x.expired ? "Expired" : "Live";
  async function patch(body: object) {
    setErr(null);
    try { await api(`/presentations/${x.id}`, { method: "PATCH", json: body }); onChanged(); } catch (e) { setErr(e); }
  }
  async function regenerate() {
    if (!confirm("Issue a new link? The current link will stop working immediately.")) return;
    try { onNewLink(await api<Presentation>(`/presentations/${x.id}/regenerate-link`, { method: "POST" })); } catch (e) { setErr(e); }
  }
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onToggle} className="min-w-0 flex-1 text-left">
          <div className="font-medium">{x.title}</div>
          <div className="text-xs text-mute">
            {x.content.render_ids.length} render{x.content.render_ids.length === 1 ? "" : "s"} · {x.content.comparisons.length} before/after · {x.content.model_revision_ids.length} 3D model{x.content.model_revision_ids.length === 1 ? "" : "s"}
            {" · "}created {formatDate(x.created_at)}{x.expires_at ? ` · expires ${formatDate(x.expires_at)}` : ""}
          </div>
        </button>
        <Badge tone={status === "Live" ? "sage" : "warn"}>{status}</Badge>
        {x.decision && <Badge tone={x.decision.decision === "approved" ? "sage" : "accent"}>{x.decision.decision === "approved" ? "Approved" : "Changes requested"}</Badge>}
        <span className="text-xs text-mute">{x.view_count} view{x.view_count === 1 ? "" : "s"}{x.last_viewed_at ? `, last ${timeAgo(x.last_viewed_at)}` : ""} · {x.comment_count} comment{x.comment_count === 1 ? "" : "s"}</span>
      </div>
      {open && (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {saved ? <>
              <Input readOnly value={saved} className="max-w-md" aria-label="Saved client link" onFocus={(e) => e.currentTarget.select()} />
              <Button size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(saved).catch(() => {})}>Copy</Button>
              <a href={saved} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">Open</a>
            </> : <span className="text-mute">The link was created in another browser.</span>}
            {canEdit && <>
              <Button size="sm" variant="secondary" onClick={regenerate}>New link</Button>
              <Button size="sm" variant="secondary" onClick={() => patch({ is_active: !x.is_active })}>{x.is_active ? "Turn off link" : "Turn link back on"}</Button>
              {x.expires_at && <Button size="sm" variant="secondary" onClick={() => patch({ clear_expiry: true })}>Remove expiry</Button>}
            </>}
          </div>
          <ErrorNote error={err} />
          {x.decision && (
            <div className="rounded-lg bg-[#f7f5f0] px-3 py-2 text-sm">
              <strong>{x.decision.decision === "approved" ? "Approved" : "Changes requested"}</strong> by {x.decision.name} {timeAgo(x.decision.at)}{x.decision.note ? `: “${x.decision.note}”` : ""}
            </div>
          )}
          <Feedback id={x.id} canEdit={canEdit} onChanged={onChanged} />
        </div>
      )}
    </Card>
  );
}

function Feedback({ id, canEdit, onChanged }: { id: string; canEdit: boolean; onChanged(): void }) {
  const { data, mutate } = useApi<PresentationComment[]>(`/presentations/${id}/comments`);
  const [body, setBody] = useState("");
  const comments = data?.filter((c) => c.entity_type !== "decision") ?? [];
  return (
    <div>
      <div className="mb-2 text-sm font-medium">Client comments</div>
      {comments.length === 0 && <p className="text-sm text-mute">No comments yet.</p>}
      <ul className="space-y-2">
        {comments.map((c) => (
          <li key={c.id} className={clsx("rounded-lg px-3 py-2 text-sm", c.from_client ? "bg-[#f7f5f0]" : "bg-white ring-1 ring-line")}>
            <div className="text-xs text-mute"><strong className="text-ink">{c.author_name}</strong>{c.from_client ? " (client)" : ""} · {timeAgo(c.created_at)}{c.entity_type !== "general" ? ` · on a ${c.entity_type}` : ""}</div>
            <p className="whitespace-pre-line">{c.body}</p>
          </li>
        ))}
      </ul>
      {canEdit && (
        <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (!body.trim()) return; await api(`/presentations/${id}/comments`, { method: "POST", json: { body } }); setBody(""); mutate(); onChanged(); }}>
          <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Reply to your client (shown on their page)" maxLength={2000} />
          <Button size="sm">Reply</Button>
        </form>
      )}
    </div>
  );
}

function CreateDialog({ p, onClose, onCreated }: { p: ProjectDetail; onClose(): void; onCreated(x: Presentation): void }) {
  const { data: renders } = useApi<Render[]>(`/projects/${p.id}/renders`);
  const { data: docs } = useApi<ProjectDocument[]>(`/projects/${p.id}/documents`);
  const [models, setModels] = useState<(Model3D & { area: string })[] | null>(null);
  useEffect(() => {
    Promise.all(p.areas.map((a) => api<Model3D[]>(`/areas/${a.id}/models`).then((ms) => ms.map((m) => ({ ...m, area: a.name })))))
      .then((x) => setModels(x.flat())).catch(() => setModels([]));
  }, [p.areas]);
  const done = renders?.filter((r) => r.status === "done" && r.file) ?? [];
  const photos = docs?.filter((d) => d.doc_type === "site_photo") ?? [];

  const [title, setTitle] = useState(`${p.name}: design proposal`);
  const [message, setMessage] = useState("");
  const [renderIds, setRenderIds] = useState<string[]>([]);
  const [revIds, setRevIds] = useState<string[]>([]);
  const [pairs, setPairs] = useState<{ photo_document_id: string; render_id: string }[]>([]);
  const [perm, setPerm] = useState({ walkthrough: true, comments: true, decision: true });
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const x = await api<Presentation>(`/projects/${p.id}/presentations`, {
        method: "POST",
        json: { title, permissions: perm, expires_at: expires ? new Date(expires + "T23:59:59").toISOString() : null,
                content: { message: message || null, render_ids: renderIds, model_revision_ids: revIds, comparisons: pairs.filter((x) => x.photo_document_id && x.render_id) } },
      });
      onCreated(x);
    } catch (x) { setErr(x); setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title="New client presentation" wide>
      <form onSubmit={submit} className="space-y-5 p-5">
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></Field>
        <Field label="Message to your client" hint="Optional. Shown at the top of the page.">
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={4000} placeholder="Hi Jane, here is the kitchen design we discussed…" />
        </Field>

        <div>
          <div className="mb-2 text-sm font-medium">Renders <span className="font-normal text-mute">({renderIds.length} selected)</span></div>
          {done.length === 0 ? <p className="text-sm text-mute">No finished renders yet. Create them in the 3D studio.</p> : (
            <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto md:grid-cols-4">
              {done.map((r) => (
                <button type="button" key={r.id} onClick={() => toggle(renderIds, setRenderIds, r.id)} aria-pressed={renderIds.includes(r.id)}
                  className={clsx("overflow-hidden rounded-md border-2 text-left", renderIds.includes(r.id) ? "border-[#c9a876]" : "border-transparent")}>
                  <img src={fileUrl(r.file!.id)} alt={r.label ?? "render"} className="aspect-video w-full object-cover" />
                  <div className="truncate px-1 py-0.5 text-[11px]">{r.label ?? r.area_name} · {r.engine === "blender" ? "photoreal" : "preview"}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="mb-2 text-sm font-medium">3D models for the walkthrough</div>
          {models === null ? <p className="text-sm text-mute">Loading…</p> : models.length === 0 ? <p className="text-sm text-mute">No 3D models in this project.</p> : (
            <div className="space-y-1">
              {models.map((m) => (
                <label key={m.id} className="flex items-center gap-2 text-sm">
                  <span className="w-40 truncate text-mute">{m.area}: {m.name}</span>
                  <select className="rounded-md border border-line bg-white px-2 py-1 text-sm" aria-label={`Revision of ${m.name}`}
                    value={m.revisions.find((r) => revIds.includes(r.id))?.id ?? ""}
                    onChange={(e) => setRevIds([...revIds.filter((id) => !m.revisions.some((r) => r.id === id)), ...(e.target.value ? [e.target.value] : [])])}>
                    <option value="">Not included</option>
                    {m.revisions.map((r) => <option key={r.id} value={r.id}>v{r.version_number} · {r.description ?? r.source}{r.source === "sample" ? " (sample)" : ""}</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="mb-2 text-sm font-medium">Before &amp; after</div>
          {photos.length === 0 || done.length === 0 ? <p className="text-sm text-mute">Needs at least one existing-condition photo and one finished render.</p> : <>
            {pairs.map((pair, i) => (
              <div key={i} className="mb-2 flex gap-2">
                <select aria-label="Before photo" className="flex-1 rounded-md border border-line bg-white px-2 py-1 text-sm" value={pair.photo_document_id} onChange={(e) => setPairs(pairs.map((x, j) => (j === i ? { ...x, photo_document_id: e.target.value } : x)))}>
                  {photos.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
                <select aria-label="After render" className="flex-1 rounded-md border border-line bg-white px-2 py-1 text-sm" value={pair.render_id} onChange={(e) => setPairs(pairs.map((x, j) => (j === i ? { ...x, render_id: e.target.value } : x)))}>
                  {done.map((r) => <option key={r.id} value={r.id}>{r.label ?? r.area_name} · {r.engine === "blender" ? "photoreal" : "preview"}</option>)}
                </select>
                <button type="button" className="text-sm text-mute hover:text-ink" onClick={() => setPairs(pairs.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
            <Button type="button" size="sm" variant="secondary" onClick={() => setPairs([...pairs, { photo_document_id: photos[0].id, render_id: done[0].id }])}>Add comparison</Button>
          </>}
        </div>

        <div className="flex flex-wrap gap-5 text-sm">
          {([["walkthrough", "Interactive 3D"], ["comments", "Client comments"], ["decision", "Approve / request changes"]] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={perm[k]} onChange={(e) => setPerm({ ...perm, [k]: e.target.checked })} /> {l}</label>
          ))}
          <label className="flex items-center gap-2">Link expires <input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className="rounded-md border border-line px-2 py-1" /></label>
        </div>
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!renderIds.length && !revIds.length && !pairs.length}>Create link</Button>
        </div>
      </form>
    </Dialog>
  );
}

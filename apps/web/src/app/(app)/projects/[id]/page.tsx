"use client";
import clsx from "clsx";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AreaPanel } from "@/components/area-panel";
import { PresentationsTab } from "@/components/presentations-tab";
import { RendersTab } from "@/components/renders-tab";
import { useCan, useSession } from "@/components/session";
import { Button, Card, Dialog, Empty, ErrorNote, Field, Input, Select, Spinner, Textarea } from "@/components/ui";
import { api, fileUrl, useApi } from "@/lib/api";
import { PROJECT_CATEGORIES, PROJECT_STATUSES, bytes, formatDate, humanize, timeAgo } from "@/lib/format";
import type { Activity, ProjectDetail, ProjectDocument } from "@/lib/types";

const TABS = ["Areas", "Renders", "Client presentations", "Details & team", "Documents & photos", "Activity"] as const;

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const canEdit = useCan("designer");
  const { data: p, error, mutate } = useApi<ProjectDetail>(`/projects/${id}`);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Areas");
  const [areaId, setAreaId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [areaOpen, setAreaOpen] = useState(false);
  const [statusErr, setStatusErr] = useState<unknown>(null);

  if (error) return <ErrorNote error={error} />;
  if (!p) return <div className="py-20 text-center text-mute"><Spinner /></div>;
  const area = p.areas.find((a) => a.id === areaId) ?? p.areas[0];

  async function setStatus(status: string) {
    setStatusErr(null);
    try {
      mutate(await api<ProjectDetail>(`/projects/${id}`, { method: "PATCH", json: { status } }), false);
    } catch (e) {
      setStatusErr(e);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-2 text-sm text-mute"><Link href="/projects" className="hover:text-ink">Projects</Link> / {p.name}</div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-5xl leading-tight">{p.name}</h1>
          <div className="mt-1 flex flex-wrap gap-x-4 text-sm text-ink-2">
            <span>{p.client?.name ?? "No client"}</span>
            {p.location && <span>{p.location}</span>}
            <span>{humanize(p.category)}</span>
            <span className="text-mute">Updated {timeAgo(p.updated_at)}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Select value={p.status} onChange={(e) => setStatus(e.target.value)} disabled={!canEdit} className="w-48" aria-label="Project status">
            {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </Select>
          {canEdit && <Button variant="secondary" onClick={() => setEditOpen(true)}>Edit</Button>}
        </div>
      </div>
      <ErrorNote error={statusErr} />
      <div className="mb-8 flex gap-6 border-b border-line">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={clsx("-mb-px border-b-2 pb-3 text-sm", tab === t ? "border-ink font-medium text-ink" : "border-transparent text-mute hover:text-ink")}>{t}</button>
        ))}
      </div>

      {tab === "Areas" && (
        <div className="grid gap-8 lg:grid-cols-[220px_1fr]">
          <aside>
            <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-mute">Renovation areas</div>
            <ul className="space-y-0.5">
              {p.areas.map((a) => (
                <li key={a.id}>
                  <button onClick={() => setAreaId(a.id)} className={clsx("w-full rounded-md px-3 py-2 text-left text-sm", area?.id === a.id ? "bg-white font-medium shadow-sm ring-1 ring-line" : "text-ink-2 hover:bg-paper-2")}>{a.name}</button>
                </li>
              ))}
            </ul>
            {canEdit && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAreaOpen(true)}>+ Add area</Button>}
          </aside>
          <div className="min-w-0">
            {area ? <AreaPanel key={area.id} area={area} /> : <Empty title="No renovation areas">Add an area such as “Kitchen Renovation” to organise blueprints and models.</Empty>}
          </div>
        </div>
      )}
      {tab === "Renders" && <RendersTab projectId={p.id} />}
      {tab === "Client presentations" && <PresentationsTab p={p} />}
      {tab === "Details & team" && <DetailsTab p={p} />}
      {tab === "Documents & photos" && <DocumentsTab p={p} />}
      {tab === "Activity" && <ActivityTab projectId={p.id} />}

      <EditProjectDialog p={p} open={editOpen} onClose={() => setEditOpen(false)} onSaved={(np) => mutate(np, false)} />
      <AddAreaDialog projectId={p.id} open={areaOpen} onClose={() => setAreaOpen(false)} onSaved={(aid) => { mutate(); setAreaId(aid); }} />
    </div>
  );
}

function DetailsTab({ p }: { p: ProjectDetail }) {
  const canEdit = useCan("designer");
  const { data: members } = useApi<{ user_id: string; full_name: string; role: string }[]>("/company/members");
  const { mutate } = useApi<ProjectDetail>(`/projects/${p.id}`);
  const [err, setErr] = useState<unknown>(null);
  const available = members?.filter((m) => !p.members.some((pm) => pm.user_id === m.user_id)) ?? [];
  async function add(userId: string) {
    try { await api(`/projects/${p.id}/members`, { method: "POST", json: { user_id: userId } }); mutate(); } catch (e) { setErr(e); }
  }
  async function remove(userId: string) {
    try { await api(`/projects/${p.id}/members/${userId}`, { method: "DELETE" }); mutate(); } catch (e) { setErr(e); }
  }
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="p-6 lg:col-span-2">
        <h3 className="mb-4 font-display text-2xl">Project</h3>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs uppercase tracking-wider text-mute">Description</dt><dd className="mt-1 whitespace-pre-wrap">{p.description || "—"}</dd></div>
          <div><dt className="text-xs uppercase tracking-wider text-mute">Notes</dt><dd className="mt-1 whitespace-pre-wrap">{p.notes || "—"}</dd></div>
          <div><dt className="text-xs uppercase tracking-wider text-mute">Created</dt><dd className="mt-1">{formatDate(p.created_at)}</dd></div>
          <div><dt className="text-xs uppercase tracking-wider text-mute">Contents</dt>
            <dd className="mt-1">{p.counts.blueprints} blueprints ({p.counts.blueprint_revisions} revisions) · {p.counts.models} models ({p.counts.model_revisions} revisions) · {p.counts.documents} documents</dd></div>
        </dl>
      </Card>
      <div className="space-y-6">
        <Card className="p-6">
          <h3 className="mb-3 font-display text-2xl">Client</h3>
          {p.client ? (
            <div className="space-y-1 text-sm">
              <div className="font-medium">{p.client.name}</div>
              {p.client.email && <div><a href={`mailto:${p.client.email}`} className="underline-offset-4 hover:underline">{p.client.email}</a></div>}
              {p.client.phone && <div>{p.client.phone}</div>}
              {p.client.address && <div className="text-ink-2">{p.client.address}</div>}
            </div>
          ) : <p className="text-sm text-mute">No client linked. Use Edit to assign one.</p>}
        </Card>
        <Card className="p-6">
          <h3 className="mb-3 font-display text-2xl">Team</h3>
          <ul className="space-y-2 text-sm">
            {p.members.map((m) => (
              <li key={m.user_id} className="flex items-center justify-between">
                <span>{m.full_name} <span className="text-xs text-mute">{m.role}</span></span>
                {canEdit && <button className="text-xs text-mute hover:text-danger" onClick={() => remove(m.user_id)}>Remove</button>}
              </li>
            ))}
          </ul>
          {canEdit && available.length > 0 && (
            <Select className="mt-3" value="" onChange={(e) => e.target.value && add(e.target.value)} aria-label="Add team member">
              <option value="">Add team member…</option>
              {available.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
            </Select>
          )}
          <ErrorNote error={err} />
        </Card>
      </div>
    </div>
  );
}

function DocumentsTab({ p }: { p: ProjectDetail }) {
  const canEdit = useCan("designer");
  const { data, mutate } = useApi<ProjectDocument[]>(`/projects/${p.id}/documents`);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (!f.get("area_id")) f.delete("area_id");
    setBusy(true); setErr(null);
    try { await api(`/projects/${p.id}/documents`, { method: "POST", body: f }); form.reset(); mutate(); } catch (x) { setErr(x); } finally { setBusy(false); }
  }
  const photos = data?.filter((d) => d.doc_type === "site_photo") ?? [];
  const docs = data?.filter((d) => d.doc_type !== "site_photo") ?? [];
  return (
    <div className="space-y-8">
      {canEdit && (
        <Card className="p-5">
          <form onSubmit={submit} className="grid items-end gap-3 md:grid-cols-[1fr_1fr_160px_180px_auto]">
            <Field label="File"><Input name="file" type="file" required className="pt-2" /></Field>
            <Field label="Title"><Input name="title" placeholder="Defaults to filename" /></Field>
            <Field label="Type"><Select name="doc_type"><option value="document">Document</option><option value="site_photo">Existing-condition photo</option></Select></Field>
            <Field label="Area"><Select name="area_id"><option value="">Whole project</option>{p.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
            <Button loading={busy}>Upload</Button>
          </form>
          <div className="mt-2"><ErrorNote error={err} /></div>
        </Card>
      )}
      <section>
        <h3 className="mb-3 font-display text-2xl">Existing-condition photos</h3>
        {photos.length === 0 ? <p className="text-sm text-mute">No photos yet. These will power before-and-after comparisons.</p> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {photos.map((d) => (
              <a key={d.id} href={fileUrl(d.file.id)} target="_blank" className="overflow-hidden rounded-lg border border-line bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(d.file.id)} alt={d.title} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                <div className="truncate px-2 py-1.5 text-xs">{d.title}</div>
              </a>
            ))}
          </div>
        )}
      </section>
      <section>
        <h3 className="mb-3 font-display text-2xl">Documents</h3>
        {docs.length === 0 ? <p className="text-sm text-mute">No documents yet.</p> : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div><div className="font-medium">{d.title}</div><div className="text-xs text-mute">{d.file.original_filename} · {bytes(d.file.size_bytes)} · {timeAgo(d.created_at)}</div></div>
                <a href={fileUrl(d.file.id, true)} className="text-ink-2 underline-offset-4 hover:underline">Download</a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ActivityTab({ projectId }: { projectId: string }) {
  const { data } = useApi<Activity[]>(`/projects/${projectId}/activity`);
  if (!data) return <Spinner />;
  return (
    <ol className="relative ml-2 space-y-5 border-l border-line pl-6">
      {data.map((a) => (
        <li key={a.id} className="relative">
          <span className="absolute -left-[29px] top-1.5 size-2.5 rounded-full border-2 border-paper bg-accent" />
          <div className="text-sm">{a.summary}</div>
          <div className="text-xs text-mute">{a.actor_name ?? "Someone"} · {formatDate(a.created_at)}</div>
        </li>
      ))}
    </ol>
  );
}

function EditProjectDialog({ p, open, onClose, onSaved }: { p: ProjectDetail; open: boolean; onClose: () => void; onSaved: (p: ProjectDetail) => void }) {
  const router = useRouter();
  const isAdmin = useCan("admin");
  const s = useSession();
  const { data: clients } = useApi<{ id: string; name: string }[]>(open ? "/clients" : null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => ((f.get(k) as string) ?? "").trim() || null;
    setBusy(true); setErr(null);
    try {
      onSaved(await api<ProjectDetail>(`/projects/${p.id}`, { method: "PATCH", json: {
        name: v("name"), location: v("location"), description: v("description"), notes: v("notes"), category: v("category"), client_id: v("client_id"),
      } }));
      onClose();
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }
  async function del() {
    if (!window.confirm(`Delete ${p.name} and all its blueprints, models and history? This cannot be undone.`)) return;
    try { await api(`/projects/${p.id}`, { method: "DELETE" }); router.replace("/projects"); } catch (x) { setErr(x); }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Edit project" wide>
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2" key={p.updated_at}>
        <Field label="Name" className="md:col-span-2"><Input name="name" defaultValue={p.name} required /></Field>
        <Field label="Client">
          <Select name="client_id" defaultValue={p.client?.id ?? ""}>
            <option value="">No client</option>
            {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Category"><Select name="category" defaultValue={p.category}>{PROJECT_CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</Select></Field>
        <Field label="Location" className="md:col-span-2"><Input name="location" defaultValue={p.location ?? ""} /></Field>
        <Field label="Description"><Textarea name="description" defaultValue={p.description ?? ""} rows={5} /></Field>
        <Field label="Internal notes"><Textarea name="notes" defaultValue={p.notes ?? ""} rows={5} /></Field>
        <div className="md:col-span-2"><ErrorNote error={err} /></div>
        <div className="flex items-center justify-between md:col-span-2">
          {isAdmin ? <Button type="button" variant="danger" onClick={del} title={`Only admins of ${s.company.name} can delete`}>Delete project</Button> : <span />}
          <div className="flex gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy}>Save</Button></div>
        </div>
      </form>
    </Dialog>
  );
}

function AddAreaDialog({ projectId, open, onClose, onSaved }: { projectId: string; open: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const [err, setErr] = useState<unknown>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const a = await api<{ id: string }>(`/projects/${projectId}/areas`, { method: "POST", json: { name: f.get("name"), description: f.get("description") || null } });
      onSaved(a.id); onClose();
    } catch (x) { setErr(x); }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Add renovation area">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name"><Input name="name" required placeholder="Basement Renovation" autoFocus /></Field>
        <Field label="Description"><Textarea name="description" /></Field>
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button>Add area</Button></div>
      </form>
    </Dialog>
  );
}

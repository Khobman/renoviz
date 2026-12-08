"use client";
/* eslint-disable @next/next/no-img-element -- files are served by our API behind the share token */
import clsx from "clsx";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { BeforeAfter } from "@/components/renders-tab";
import { api, useApi } from "@/lib/api";
import { readableOn, timeAgo } from "@/lib/format";
import type { PresentationComment, PublicPresentation, PublicRender } from "@/lib/types";

const PublicViewer = dynamic(() => import("@/components/studio/public-viewer").then((m) => m.PublicViewer), {
  ssr: false, loading: () => <div className="flex h-[70vh] items-center justify-center rounded-xl bg-[#1b1b1b] text-sm text-[#999]">Loading 3D viewer…</div>,
});

const NAME_KEY = "renoviz-client-name";

export function ClientPresentation({ token }: { token: string }) {
  const { data, error, mutate } = useApi<PublicPresentation>(`/public/p/${token}`, { revalidateOnFocus: false });
  const [modelIdx, setModelIdx] = useState(0);
  const [lightbox, setLightbox] = useState<PublicRender | null>(null);
  const [name, setName] = useClientName();

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper p-6 text-center">
        <div><p className="font-display text-3xl">This link isn’t available</p><p className="mt-2 text-sm text-mute">{error.message}. Ask your designer for a new link.</p></div>
      </div>
    );
  }
  if (!data) return <div className="flex min-h-screen items-center justify-center bg-paper text-sm text-mute">Loading presentation…</div>;

  const accent = data.company.primary_color || "#c9a876";
  const model = data.models[modelIdx];
  const base = `/public/p/${token}`;
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            {data.company.logo_url ? <img src={data.company.logo_url} alt={data.company.name} className="h-9 w-auto" /> :
              <span className="flex size-9 items-center justify-center rounded-md font-display text-xl text-white" style={{ background: accent, color: readableOn(accent) }}>{data.company.name.slice(0, 1)}</span>}
            <div><div className="font-medium">{data.company.name}</div>{data.company.tagline && <div className="text-xs text-mute">{data.company.tagline}</div>}</div>
          </div>
          <div className="text-right text-xs text-mute">
            {data.company.phone && <div>{data.company.phone}</div>}
            {data.company.website && <a href={data.company.website.startsWith("http") ? data.company.website : `https://${data.company.website}`} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{data.company.website}</a>}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-14 px-6 py-10">
        <section>
          <p className="text-xs uppercase tracking-[0.18em] text-mute">{data.project.name}{data.project.location ? ` · ${data.project.location}` : ""}</p>
          <h1 className="mt-2 font-display text-5xl">{data.title}</h1>
          {data.message && <p className="mt-4 max-w-3xl whitespace-pre-line text-ink-2">{data.message}</p>}
          {data.decision && <DecisionBanner d={data.decision} />}
        </section>

        {data.renders.length > 0 && (
          <section>
            <h2 className="mb-4 font-display text-3xl">Design renders</h2>
            <div className={clsx("grid gap-4", data.renders.length === 1 ? "grid-cols-1" : "md:grid-cols-2")}>
              {data.renders.map((r, i) => (
                <button key={r.id} onClick={() => setLightbox(r)} className={clsx("group overflow-hidden rounded-xl border border-line bg-white text-left", i === 0 && data.renders.length > 2 && "md:col-span-2")}>
                  <img src={r.url} alt={r.label ?? r.area_name} className="w-full object-cover transition group-hover:opacity-95" style={{ aspectRatio: `${r.width} / ${r.height}` }} loading="lazy" />
                  <div className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span>{r.label ?? r.area_name}</span>
                    <span className="text-xs text-mute">{r.engine === "blender" ? "Photorealistic render" : "3D preview"}</span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {data.comparisons.length > 0 && (
          <section>
            <h2 className="mb-1 font-display text-3xl">Before &amp; after</h2>
            <p className="mb-4 text-sm text-mute">Drag across the image to compare today’s space with the proposed design.</p>
            <div className="space-y-8">
              {data.comparisons.map((c, i) => (
                <div key={i}>
                  {c.title && <div className="mb-2 font-medium">{c.title}</div>}
                  <BeforeAfter before={c.before.url} after={c.after.url} />
                </div>
              ))}
            </div>
          </section>
        )}

        {model && (
          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-3xl">Explore in 3D</h2>
                <p className="text-sm text-mute">Look around the design, jump to a room, or walk through it at eye level.</p>
              </div>
              {data.models.length > 1 && (
                <div className="flex gap-1 rounded-lg bg-white p-1 text-sm shadow-sm">
                  {data.models.map((m, i) => (
                    <button key={m.id} onClick={() => setModelIdx(i)} className={clsx("rounded px-3 py-1.5", i === modelIdx ? "text-white" : "text-ink-2 hover:bg-[#f2f0eb]")} style={i === modelIdx ? { background: accent, color: readableOn(accent) } : undefined}>{m.area_name}: {m.name}</button>
                  ))}
                </div>
              )}
            </div>
            <PublicViewer key={model.id} model={model} data={data} accent={accent} />
            {model.source === "sample" && <p className="mt-2 text-xs text-mute">This is a sample model used for demonstration, not a model of your home.</p>}
            {model.source !== "sample" && <p className="mt-2 text-xs text-mute">Furniture, finishes and lighting are representative. Final selections and site measurements may differ.</p>}
          </section>
        )}

        {(data.permissions.decision || data.permissions.comments) && (
          <section className="grid gap-8 md:grid-cols-[1fr_1.2fr]">
            {data.permissions.decision && <DecisionBox name={name} setName={setName} base={base} accent={accent} onDone={() => mutate()} current={data.decision} />}
            {data.permissions.comments && <Comments name={name} setName={setName} base={base} accent={accent} comments={data.comments} onDone={() => mutate()} />}
          </section>
        )}
      </main>
      <footer className="border-t border-line py-6 text-center text-xs text-mute">Prepared by {data.company.name}</footer>

      {lightbox && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4" onClick={() => setLightbox(null)}>
          <div className="mb-2 flex justify-between text-sm text-white"><span>{lightbox.label ?? lightbox.area_name}</span><button>Close</button></div>
          <img src={lightbox.url} alt={lightbox.label ?? ""} className="m-auto max-h-full max-w-full object-contain" />
        </div>
      )}
    </div>
  );
}

function useClientName() {
  const [name, setName] = useState("");
  useEffect(() => {
    const saved = localStorage.getItem(NAME_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from localStorage after mount (not available during SSR)
    if (saved) setName(saved);
  }, []);
  return [name, (v: string) => { setName(v); localStorage.setItem(NAME_KEY, v); }] as const;
}

function DecisionBanner({ d }: { d: NonNullable<PublicPresentation["decision"]> }) {
  const ok = d.decision === "approved";
  return (
    <div className={clsx("mt-6 rounded-lg border px-4 py-3 text-sm", ok ? "border-[#9cc49c] bg-[#eef7ee]" : "border-[#e0c08a] bg-[#fdf6e9]")}>
      <strong>{ok ? "Approved" : "Changes requested"}</strong> by {d.name} {timeAgo(d.at)}{d.note ? `: “${d.note}”` : ""}
    </div>
  );
}

type NameProps = { name: string; setName(v: string): void };

function DecisionBox({ name, setName, base, accent, onDone, current }: NameProps & { base: string; accent: string; onDone(): void; current: PublicPresentation["decision"] }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send(decision: "approved" | "changes_requested") {
    if (!name.trim()) { setErr("Please enter your name."); return; }
    if (decision === "changes_requested" && !note.trim()) { setErr("Tell your designer what you would like changed."); return; }
    setBusy(true); setErr(null);
    try { await api(`${base}/decision`, { method: "POST", json: { name, decision, note } }); setNote(""); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  return (
    <div className="rounded-xl border border-line bg-white p-5">
      <h2 className="font-display text-2xl">Your decision</h2>
      <p className="mb-3 text-sm text-mute">{current ? "You can update your decision at any time." : "Let your designer know whether this design is ready to go ahead."}</p>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={100} className="mb-2 w-full rounded-md border border-line px-3 py-2 text-sm" />
      <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notes (required if you’d like changes)" maxLength={2000} className="h-24 w-full rounded-md border border-line px-3 py-2 text-sm" />
      {err && <p className="mt-1 text-sm text-[#a33]">{err}</p>}
      <div className="mt-3 flex gap-2">
        <button disabled={busy} onClick={() => send("approved")} className="flex-1 rounded-md px-3 py-2 text-sm font-medium text-white disabled:opacity-60" style={{ background: accent, color: readableOn(accent) }}>Approve design</button>
        <button disabled={busy} onClick={() => send("changes_requested")} className="flex-1 rounded-md border border-line px-3 py-2 text-sm disabled:opacity-60">Request changes</button>
      </div>
    </div>
  );
}

function Comments({ name, setName, base, accent, comments, onDone }: NameProps & { base: string; accent: string; comments: PresentationComment[]; onDone(): void }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !body.trim()) { setErr("Please enter your name and a comment."); return; }
    setBusy(true); setErr(null);
    try { await api(`${base}/comments`, { method: "POST", json: { name, body } }); setBody(""); onDone(); }
    catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    setBusy(false);
  }
  return (
    <div>
      <h2 className="mb-3 font-display text-2xl">Questions &amp; comments</h2>
      <ul className="mb-4 space-y-3">
        {comments.length === 0 && <li className="text-sm text-mute">No comments yet.</li>}
        {comments.map((c) => (
          <li key={c.id} className={clsx("rounded-lg px-4 py-3 text-sm", c.from_client ? "bg-white" : "bg-[#f2f0eb]")}>
            <div className="mb-1 text-xs text-mute"><strong className="text-ink">{c.author_name}</strong>{!c.from_client && " (designer)"} · {timeAgo(c.created_at)}</div>
            <p className="whitespace-pre-line">{c.body}</p>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="space-y-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={100} className="w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ask a question or leave a comment" maxLength={2000} className="h-20 w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />
        {err && <p className="text-sm text-[#a33]">{err}</p>}
        <button disabled={busy} className="rounded-md px-4 py-2 text-sm font-medium text-white disabled:opacity-60" style={{ background: accent, color: readableOn(accent) }}>{busy ? "Sending…" : "Send comment"}</button>
      </form>
    </div>
  );
}

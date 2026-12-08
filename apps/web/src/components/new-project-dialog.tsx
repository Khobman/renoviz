"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, useApi } from "@/lib/api";
import { PROJECT_CATEGORIES, humanize } from "@/lib/format";
import type { Client, ProjectDetail } from "@/lib/types";
import { Button, Dialog, ErrorNote, Field, Input, Select, Textarea } from "./ui";

export function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { data: clients } = useApi<Client[]>(open ? "/clients" : null);
  const [clientMode, setClientMode] = useState<"existing" | "new">("new");
  const [areas, setAreas] = useState<string[]>(["Kitchen Renovation"]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => (f.get(k) as string)?.trim() || null;
    const body: Record<string, unknown> = {
      name: s("name"), location: s("location"), description: s("description"), category: s("category"),
      areas: areas.map((a) => a.trim()).filter(Boolean).map((name) => ({ name })),
    };
    if (clientMode === "existing" && s("client_id")) body.client_id = s("client_id");
    if (clientMode === "new" && s("client_name")) body.new_client = { name: s("client_name"), email: s("client_email"), phone: s("client_phone") };
    setBusy(true);
    setError(null);
    try {
      const p = await api<ProjectDetail>("/projects", { method: "POST", json: body });
      router.push(`/projects/${p.id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="New project" wide>
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <Field label="Project name" className="md:col-span-2"><Input name="name" required placeholder="Smith Residence" autoFocus /></Field>
        <Field label="Category">
          <Select name="category" defaultValue="whole_home">{PROJECT_CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</Select>
        </Field>
        <Field label="Location"><Input name="location" placeholder="Street, city" /></Field>
        <div className="md:col-span-2">
          <div className="mb-1.5 flex items-center gap-4 text-[12px] font-medium uppercase tracking-wider text-ink-2">
            Client
            {(["new", "existing"] as const).map((m) => (
              <label key={m} className="flex items-center gap-1 normal-case tracking-normal text-ink-2">
                <input type="radio" checked={clientMode === m} onChange={() => setClientMode(m)} /> {m === "new" ? "New client" : "Existing client"}
              </label>
            ))}
          </div>
          {clientMode === "new" ? (
            <div className="grid gap-2 md:grid-cols-3">
              <Input name="client_name" placeholder="Client name" />
              <Input name="client_email" type="email" placeholder="Email (optional)" />
              <Input name="client_phone" placeholder="Phone (optional)" />
            </div>
          ) : (
            <Select name="client_id" defaultValue="">
              <option value="">No client</option>
              {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
        </div>
        <Field label="Description" className="md:col-span-2"><Textarea name="description" placeholder="Scope of the renovation" /></Field>
        <div className="md:col-span-2">
          <div className="mb-1.5 text-[12px] font-medium uppercase tracking-wider text-ink-2">Renovation areas</div>
          <div className="space-y-2">
            {areas.map((a, i) => (
              <div key={i} className="flex gap-2">
                <Input value={a} onChange={(e) => setAreas(areas.map((x, j) => (j === i ? e.target.value : x)))} placeholder="e.g. Basement Renovation" />
                <Button type="button" variant="ghost" onClick={() => setAreas(areas.filter((_, j) => j !== i))} aria-label="Remove area">✕</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setAreas([...areas, ""])}>Add area</Button>
          </div>
        </div>
        <div className="md:col-span-2"><ErrorNote error={error} /></div>
        <div className="flex justify-end gap-2 md:col-span-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy}>Create project</Button>
        </div>
      </form>
    </Dialog>
  );
}

"use client";
import { useState } from "react";
import { useCan } from "@/components/session";
import { Button, Card, Dialog, Empty, ErrorNote, Field, Input, PageHeader, Spinner, Textarea } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import type { Client } from "@/lib/types";

export default function ClientsPage() {
  const canEdit = useCan("designer");
  const { data, mutate, error } = useApi<Client[]>("/clients");
  const [editing, setEditing] = useState<Client | "new" | null>(null);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Clients" actions={canEdit && <Button onClick={() => setEditing("new")}>New client</Button>} />
      <ErrorNote error={error} />
      {!data ? <Spinner /> : data.length === 0 ? <Empty title="No clients yet">Clients are also created when you start a project.</Empty> : (
        <Card>
          <ul className="divide-y divide-line">
            {data.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-5 py-4">
                <div>
                  <div className="font-medium">{c.name}</div>
                  <div className="text-sm text-mute">{[c.email, c.phone, c.address].filter(Boolean).join(" · ") || "No contact details"}</div>
                </div>
                {canEdit && <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>Edit</Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editing && <ClientDialog client={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { mutate(); setEditing(null); }} />}
    </div>
  );
}

function ClientDialog({ client, onClose, onSaved }: { client: Client | null; onClose: () => void; onSaved: () => void }) {
  const [err, setErr] = useState<unknown>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => ((f.get(k) as string) ?? "").trim() || null;
    const json = { name: v("name"), email: v("email"), phone: v("phone"), address: v("address"), notes: v("notes") };
    try {
      await api(client ? `/clients/${client.id}` : "/clients", { method: client ? "PATCH" : "POST", json });
      onSaved();
    } catch (x) { setErr(x); }
  }
  return (
    <Dialog open onClose={onClose} title={client ? "Edit client" : "New client"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name"><Input name="name" defaultValue={client?.name} required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Email"><Input name="email" type="email" defaultValue={client?.email ?? ""} /></Field>
          <Field label="Phone"><Input name="phone" defaultValue={client?.phone ?? ""} /></Field>
        </div>
        <Field label="Address"><Input name="address" defaultValue={client?.address ?? ""} /></Field>
        <Field label="Notes"><Textarea name="notes" defaultValue={client?.notes ?? ""} /></Field>
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button>Save</Button></div>
      </form>
    </Dialog>
  );
}

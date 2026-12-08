"use client";
import { useState } from "react";
import { useCan, useSession } from "@/components/session";
import { Button, Card, ErrorNote, Field, Input, PageHeader, Select } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { bytes, humanize } from "@/lib/format";
import type { Company } from "@/lib/types";

interface Member { user_id: string; email: string; full_name: string; role: string }

export default function SettingsPage() {
  const s = useSession();
  const isAdmin = useCan("admin");
  const { data: company, mutate } = useApi<Company>("/company");
  const { data: members, mutate: mutMembers } = useApi<Member[]>("/company/members");
  const { data: storage } = useApi<{ total_bytes: number; by_kind: Record<string, { files: number; bytes: number }> }>("/company/storage");
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [memberErr, setMemberErr] = useState<unknown>(null);

  async function saveCompany(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => ((f.get(k) as string) ?? "").trim() || null;
    setErr(null); setSaved(false);
    try {
      mutate(await api<Company>("/company", { method: "PATCH", json: {
        name: v("name"), website: v("website"), phone: v("phone"), address: v("address"),
        branding: { primary_color: v("primary_color"), accent_color: v("accent_color"), tagline: v("tagline") },
      } }), false);
      setSaved(true);
    } catch (x) { setErr(x); }
  }
  async function addMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form));
    setMemberErr(null);
    try { await api("/company/members", { method: "POST", json: { ...f, temporary_password: f.temporary_password || null } }); form.reset(); mutMembers(); }
    catch (x) { setMemberErr(x); }
  }
  async function memberAction(m: Member, role: string | null) {
    setMemberErr(null);
    try {
      if (role) await api(`/company/members/${m.user_id}`, { method: "PATCH", json: { role } });
      else if (window.confirm(`Remove ${m.full_name} from ${s.company.name}?`)) await api(`/company/members/${m.user_id}`, { method: "DELETE" });
      mutMembers();
    } catch (x) { setMemberErr(x); }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader title="Settings" />
      {company && (
        <Card className="p-6">
          <h2 className="mb-4 font-display text-2xl">Company profile & branding</h2>
          <form onSubmit={saveCompany} className="grid gap-4 md:grid-cols-2">
            <Field label="Company name"><Input name="name" defaultValue={company.name} disabled={!isAdmin} required /></Field>
            <Field label="Website"><Input name="website" defaultValue={company.website ?? ""} disabled={!isAdmin} /></Field>
            <Field label="Phone"><Input name="phone" defaultValue={company.phone ?? ""} disabled={!isAdmin} /></Field>
            <Field label="Address"><Input name="address" defaultValue={company.address ?? ""} disabled={!isAdmin} /></Field>
            <Field label="Primary colour" hint="Used on client presentations."><Input name="primary_color" type="color" defaultValue={company.branding.primary_color ?? "#2b2a28"} disabled={!isAdmin} className="p-1" /></Field>
            <Field label="Accent colour"><Input name="accent_color" type="color" defaultValue={company.branding.accent_color ?? "#a8865b"} disabled={!isAdmin} className="p-1" /></Field>
            <Field label="Presentation tagline" className="md:col-span-2"><Input name="tagline" defaultValue={company.branding.tagline ?? ""} disabled={!isAdmin} placeholder="Craft renovations since 1998" /></Field>
            <p className="text-xs text-mute md:col-span-2">Logo upload will come with client presentations (Phase 6).</p>
            <div className="md:col-span-2"><ErrorNote error={err} /></div>
            {isAdmin && <div className="flex items-center gap-3 md:col-span-2"><Button>Save</Button>{saved && <span className="text-sm text-sage">Saved</span>}</div>}
          </form>
        </Card>
      )}
      <Card className="p-6">
        <h2 className="mb-1 font-display text-2xl">Team & permissions</h2>
        <p className="mb-4 text-sm text-mute">Owner and admins manage settings and team. Designers create and edit projects. Viewers can only look.</p>
        <ul className="mb-5 divide-y divide-line rounded-lg border border-line">
          {members?.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div><div className="font-medium">{m.full_name}</div><div className="text-xs text-mute">{m.email}</div></div>
              {isAdmin && m.role !== "owner" && m.user_id !== s.user.id ? (
                <div className="flex items-center gap-2">
                  <Select value={m.role} onChange={(e) => memberAction(m, e.target.value)} className="h-8 w-32 text-xs" aria-label="Role">
                    {["admin", "designer", "viewer"].map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
                  </Select>
                  <Button variant="ghost" size="sm" onClick={() => memberAction(m, null)}>Remove</Button>
                </div>
              ) : <span className="text-xs text-mute">{humanize(m.role)}</span>}
            </li>
          ))}
        </ul>
        {isAdmin && (
          <form onSubmit={addMember} className="grid items-end gap-3 md:grid-cols-[1fr_1fr_130px_1fr_auto]">
            <Field label="Name"><Input name="full_name" required /></Field>
            <Field label="Email"><Input name="email" type="email" required /></Field>
            <Field label="Role"><Select name="role" defaultValue="designer"><option value="admin">Admin</option><option value="designer">Designer</option><option value="viewer">Viewer</option></Select></Field>
            <Field label="Temporary password"><Input name="temporary_password" type="text" minLength={10} placeholder="For new accounts" /></Field>
            <Button>Add</Button>
          </form>
        )}
        <p className="mt-2 text-xs text-mute">Email invitations are not built yet: share the temporary password with your teammate directly.</p>
        <div className="mt-2"><ErrorNote error={memberErr} /></div>
      </Card>
      <Card className="p-6">
        <h2 className="mb-4 font-display text-2xl">Storage</h2>
        {storage && (
          <div className="text-sm">
            <div className="mb-3 font-display text-4xl tabular">{bytes(storage.total_bytes)}</div>
            <ul className="grid gap-1 sm:grid-cols-2">
              {Object.entries(storage.by_kind).map(([k, v]) => <li key={k} className="flex justify-between border-b border-line py-1"><span>{humanize(k)}</span><span className="tabular text-mute">{v.files} files · {bytes(v.bytes)}</span></li>)}
            </ul>
          </div>
        )}
      </Card>
      <Card className="p-6">
        <h2 className="mb-2 font-display text-2xl">Account</h2>
        <p className="text-sm">{s.user.full_name} · {s.user.email} · {humanize(s.role)}</p>
        <p className="mt-1 text-xs text-mute">Password change and email verification are not built yet.</p>
      </Card>
    </div>
  );
}

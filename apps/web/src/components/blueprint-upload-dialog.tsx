"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, useApi } from "@/lib/api";
import type { Blueprint, ProjectCard, ProjectDetail } from "@/lib/types";
import { Button, Dialog, ErrorNote, Field, Input, Select, Textarea } from "./ui";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.svg,.dxf,application/pdf,image/png,image/jpeg,image/svg+xml";

/** Upload a NEW blueprint (v1). If areaId is not given, the user picks project + area. */
export function BlueprintUploadDialog({ open, onClose, areaId, onDone }: { open: boolean; onClose: () => void; areaId?: string; onDone?: (bp: Blueprint) => void }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState("");
  const { data: projects } = useApi<ProjectCard[]>(open && !areaId ? "/projects" : null);
  const { data: project } = useApi<ProjectDetail>(open && !areaId && projectId ? `/projects/${projectId}` : null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const target = areaId ?? (f.get("area_id") as string);
    if (!target) return setError(new Error("Choose a renovation area"));
    f.delete("area_id");
    setBusy(true);
    setError(null);
    try {
      const bp = await api<Blueprint>(`/areas/${target}/blueprints`, { method: "POST", body: f });
      onClose();
      if (onDone) onDone(bp);
      else router.push(`/blueprints/${bp.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Upload blueprint">
      <form onSubmit={submit} className="space-y-4">
        {!areaId && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Project">
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} required>
                <option value="">Choose…</option>
                {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Renovation area">
              <Select name="area_id" required disabled={!project}>
                {project?.areas.length === 0 && <option value="">No areas, add one first</option>}
                {project?.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </Field>
          </div>
        )}
        <Field label="Blueprint name"><Input name="name" required placeholder="Main floor plan" /></Field>
        <Field label="Drawing type">
          <Select name="drawing_type" defaultValue="floor_plan">
            <option value="floor_plan">Floor plan</option><option value="elevation">Elevation</option><option value="section">Section</option>
            <option value="site_plan">Site plan</option><option value="detail">Detail</option><option value="other">Other</option>
          </Select>
        </Field>
        <Field label="File" hint="PDF, PNG, JPG, SVG or DXF. DWG is not supported yet: export to PDF or DXF first. The original file is stored unchanged.">
          <Input name="file" type="file" accept={ACCEPT} required className="pt-2" />
        </Field>
        <Field label="Description"><Textarea name="description" placeholder="What this drawing shows" /></Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy}>Upload</Button>
        </div>
      </form>
    </Dialog>
  );
}

export { ACCEPT as BLUEPRINT_ACCEPT };

"use client";
import { useState } from "react";
import { NewProjectDialog } from "@/components/new-project-dialog";
import { ProjectCard } from "@/components/project-card";
import { useCan } from "@/components/session";
import { Button, Empty, ErrorNote, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { useApi } from "@/lib/api";
import { PROJECT_CATEGORIES, PROJECT_STATUSES, humanize } from "@/lib/format";
import type { ProjectCard as P } from "@/lib/types";

export default function ProjectsPage() {
  const canEdit = useCan("designer");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [open, setOpen] = useState(false);
  const params = new URLSearchParams(Object.entries({ q, status, category }).filter(([, v]) => v));
  const { data, error, isLoading } = useApi<P[]>(`/projects?${params}`, { keepPreviousData: true });
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Projects" actions={canEdit && <Button onClick={() => setOpen(true)}>New project</Button>} />
      <div className="mb-6 flex flex-wrap gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects, clients, locations" className="max-w-sm" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-48">
          <option value="">All active statuses</option>
          {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-48">
          <option value="">All categories</option>
          {PROJECT_CATEGORIES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
      </div>
      <ErrorNote error={error} />
      {isLoading && !data ? <div className="py-20 text-center text-mute"><Spinner /></div> :
        data?.length === 0 ? <Empty title={q || status || category ? "No matching projects" : "No projects yet"} /> : (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{data?.map((p) => <ProjectCard key={p.id} p={p} />)}</div>
        )}
      <NewProjectDialog open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

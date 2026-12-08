"use client";
import Link from "next/link";
import { useState } from "react";
import { BlueprintUploadDialog } from "@/components/blueprint-upload-dialog";
import { NewProjectDialog } from "@/components/new-project-dialog";
import { ProjectCard } from "@/components/project-card";
import { useCan, useSession } from "@/components/session";
import { Badge, Button, Card, Empty, ErrorNote, PageHeader, Spinner } from "@/components/ui";
import { useApi } from "@/lib/api";
import { SOURCE_LABEL, timeAgo } from "@/lib/format";
import type { DashboardData } from "@/lib/types";

export default function Dashboard() {
  const s = useSession();
  const canEdit = useCan("designer");
  const { data, error } = useApi<DashboardData>("/dashboard");
  const [open, setOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader eyebrow={s.company.name} title={`${greeting}, ${s.user.full_name.split(" ")[0]}`}
        actions={canEdit && <>
          <Button variant="secondary" onClick={() => setUploadOpen(true)}>Upload blueprint</Button>
          <Button onClick={() => setOpen(true)}>New project</Button>
        </>} />
      <ErrorNote error={error} />
      {!data ? <div className="py-20 text-center text-mute"><Spinner /></div> : (
        <>
          <div className="mb-10 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-4">
            {[
              ["Total projects", data.stats.total_projects],
              ["Active projects", data.stats.active_projects],
              ["Pending approvals", data.stats.pending_approvals],
              ["Model revisions", data.stats.model_revisions],
            ].map(([label, n]) => (
              <div key={label} className="bg-white px-6 py-5">
                <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-mute">{label}</div>
                <div className="mt-1 font-display text-5xl tabular">{n}</div>
              </div>
            ))}
          </div>

          <section className="mb-12">
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="font-display text-2xl">Recent projects</h2>
              <Link href="/projects" className="text-sm text-ink-2 hover:text-ink">All projects →</Link>
            </div>
            {data.recent_projects.length === 0 ? (
              <Empty title="No projects yet" action={canEdit && <Button onClick={() => setOpen(true)}>Create your first project</Button>}>
                Create a project for a client, add renovation areas, then upload their existing blueprints.
              </Empty>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{data.recent_projects.map((p) => <ProjectCard key={p.id} p={p} />)}</div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="p-5">
              <h3 className="mb-3 font-display text-xl">Pending approvals</h3>
              {data.pending_approvals.length === 0 ? <p className="text-sm text-mute">Nothing waiting on clients.</p> : (
                <ul className="divide-y divide-line">
                  {data.pending_approvals.map((a, i) => (
                    <li key={i} className="py-2.5">
                      <Link href={`/projects/${a.project_id}`} className="block hover:text-accent">
                        <div className="text-sm font-medium">{a.project_name}</div>
                        <div className="text-xs text-mute">{a.label}</div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="p-5">
              <h3 className="mb-3 font-display text-xl">Recent 3D models</h3>
              {data.recent_models.length === 0 ? <p className="text-sm text-mute">No models yet. Open a project area to add one.</p> : (
                <ul className="divide-y divide-line">
                  {data.recent_models.map((m) => (
                    <li key={m.model_revision_id} className="py-2.5">
                      <Link href={`/studio/${m.model_revision_id}`} className="block hover:text-accent">
                        <div className="flex items-center justify-between gap-2 text-sm font-medium">
                          <span className="truncate">{m.model_name} v{m.version_number}</span>
                          {m.source === "sample" && <Badge tone="warn">sample</Badge>}
                        </div>
                        <div className="truncate text-xs text-mute">{m.project_name} · {m.area_name} · {timeAgo(m.created_at)}</div>
                        <span className="sr-only">{SOURCE_LABEL[m.source]}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="p-5">
              <h3 className="mb-3 font-display text-xl">Activity</h3>
              {data.recent_activity.length === 0 ? <p className="text-sm text-mute">No activity yet.</p> : (
                <ul className="space-y-3">
                  {data.recent_activity.map((a) => (
                    <li key={a.id} className="text-sm">
                      <div className="text-ink">{a.summary}</div>
                      <div className="text-xs text-mute">{a.actor_name ?? "Someone"} · {timeAgo(a.created_at)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
      <NewProjectDialog open={open} onClose={() => setOpen(false)} />
      <BlueprintUploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} />
    </div>
  );
}

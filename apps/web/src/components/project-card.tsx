import Link from "next/link";
import { fileUrl } from "@/lib/api";
import { humanize, timeAgo } from "@/lib/format";
import type { ProjectCard as P } from "@/lib/types";
import { StatusBadge } from "./ui";

export function ProjectCard({ p }: { p: P }) {
  return (
    <Link href={`/projects/${p.id}`} className="group block overflow-hidden rounded-xl border border-line bg-white transition-shadow hover:shadow-[0_8px_30px_-12px_rgba(35,34,31,0.25)]">
      <div className="relative aspect-[16/10] overflow-hidden border-b border-line bg-paper-2">
        {p.thumbnail_file_id ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fileUrl(p.thumbnail_file_id)} alt="" className="h-full w-full object-contain p-3 mix-blend-multiply transition-transform duration-500 group-hover:scale-[1.02]" loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center text-xs uppercase tracking-widest text-mute">No blueprint yet</div>
        )}
        <div className="absolute left-3 top-3"><StatusBadge status={p.status} /></div>
      </div>
      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="truncate font-display text-xl">{p.name}</h3>
          <span className="shrink-0 text-[11px] uppercase tracking-wider text-mute">{humanize(p.category)}</span>
        </div>
        <div className="mt-0.5 truncate text-sm text-ink-2">{p.client_name ?? "No client assigned"}</div>
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-mute">
          <span className="truncate">{p.current_revision ?? `${p.area_count} area${p.area_count === 1 ? "" : "s"}`}</span>
          <span className="shrink-0">{timeAgo(p.updated_at)}</span>
        </div>
      </div>
    </Link>
  );
}

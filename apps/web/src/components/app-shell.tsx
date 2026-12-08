"use client";
import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { logout, useSession } from "./session";

const NAV = [
  { href: "/", label: "Dashboard", match: (p: string) => p === "/" },
  { href: "/projects", label: "Projects", match: (p: string) => p.startsWith("/projects") || p.startsWith("/blueprints") },
  { href: "/clients", label: "Clients", match: (p: string) => p.startsWith("/clients") },
  { href: "/settings", label: "Settings", match: (p: string) => p.startsWith("/settings") },
];

export function AppShell({ children }: { children: ReactNode }) {
  const s = useSession();
  const path = usePathname();
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-line bg-paper px-4 py-6">
        <Link href="/" className="px-2 font-display text-[28px] leading-none">Renoviz</Link>
        <div className="mt-1 truncate px-2 text-xs text-mute">{s.company.name}</div>
        <nav className="mt-8 space-y-0.5">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href}
              className={clsx("block rounded-md px-2 py-1.5 text-sm transition-colors", n.match(path) ? "bg-paper-2 font-medium text-ink" : "text-ink-2 hover:bg-paper-2/60")}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto border-t border-line pt-4">
          <div className="truncate px-2 text-sm font-medium">{s.user.full_name}</div>
          <div className="truncate px-2 text-xs text-mute">{s.user.email} · {s.role}</div>
          <button onClick={logout} className="mt-3 px-2 text-xs text-mute hover:text-ink">Sign out</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-10 py-10">{children}</main>
    </div>
  );
}

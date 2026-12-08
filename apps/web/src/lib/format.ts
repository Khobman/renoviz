export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export const humanize = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export const PROJECT_STATUSES = ["lead", "design", "client_review", "approved", "in_construction", "completed", "archived"] as const;
export const PROJECT_CATEGORIES = ["kitchen", "bathroom", "basement", "whole_home", "addition", "main_floor", "exterior", "other"] as const;
export const REVISION_STATUSES = ["draft", "in_review", "approved", "superseded", "rejected"] as const;

export const SOURCE_LABEL: Record<string, string> = {
  sample: "Sample geometry (not from a blueprint)",
  upload: "Uploaded model",
  floorplan_editor: "Edited floor plan",
  reconstruction: "Reconstructed from blueprint",
};

/** Black or white text, whichever reads better on the given hex colour. */
export function readableOn(hex: string) {
  const h = hex.replace("#", "");
  if (h.length !== 6) return "#111";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? "#111" : "#fff";
}

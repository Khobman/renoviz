"use client";
import clsx from "clsx";
import { forwardRef, useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-paper hover:bg-ink-2 disabled:bg-mute",
  secondary: "bg-white text-ink border border-line-strong hover:border-ink-2 disabled:text-mute",
  ghost: "text-ink-2 hover:bg-paper-2 disabled:text-mute",
  danger: "bg-white text-danger border border-line-strong hover:border-danger",
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }>(
  function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...p }, ref) {
    return (
      <button ref={ref} disabled={disabled || loading}
        className={clsx("inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:cursor-not-allowed",
          size === "sm" ? "h-8 px-3 text-[13px]" : "h-10 px-4 text-sm", variants[variant], className)} {...p}>
        {loading && <Spinner className="size-3.5" />}
        {children}
      </button>
    );
  });

const field = "w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink placeholder:text-mute focus:border-ink-2 focus:outline-none focus:ring-2 focus:ring-accent-soft";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={clsx(field, "h-10", className)} {...p} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={clsx(field, "min-h-20 py-2", className)} {...p} />;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...p }, ref) {
  return <select ref={ref} className={clsx(field, "h-10 pr-8", className)} {...p} />;
});

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1.5 block text-[12px] font-medium uppercase tracking-wider text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-mute">{hint}</span>}
    </label>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={clsx("inline-block animate-spin rounded-full border-2 border-current border-r-transparent", className ?? "size-4")} aria-label="Loading" />;
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent" | "sage" | "danger" | "warn"; className?: string }) {
  const tones = {
    neutral: "bg-paper-2 text-ink-2 border-line",
    accent: "bg-accent-soft text-accent border-[#e2d4bd]",
    sage: "bg-[#e7ebe3] text-sage border-[#d3dbcd]",
    danger: "bg-[#f4e4e0] text-danger border-[#e9cdc6]",
    warn: "bg-[#f6ecd6] text-[#8a6a1f] border-[#ecdcb4]",
  };
  return <span className={clsx("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium", tones[tone], className)}>{children}</span>;
}

const statusTone: Record<string, "neutral" | "accent" | "sage" | "danger" | "warn"> = {
  lead: "neutral", design: "accent", client_review: "warn", approved: "sage", in_construction: "accent", completed: "sage", archived: "neutral",
  draft: "neutral", in_review: "warn", superseded: "neutral", rejected: "danger",
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone[status] ?? "neutral"}>{status.replace(/_/g, " ")}</Badge>;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("rounded-xl border border-line bg-white", className)}>{children}</div>;
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div role="alert" className="rounded-md border border-[#e9cdc6] bg-[#f8ece9] px-3 py-2 text-sm text-danger">{msg}</div>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong px-6 py-12 text-center">
      <p className="font-display text-2xl text-ink">{title}</p>
      {children && <div className="mt-2 max-w-md text-sm text-mute">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/30 p-4 pt-[8vh] backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={clsx("w-full rounded-xl border border-line bg-paper shadow-2xl", wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="font-display text-2xl">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-mute hover:text-ink" aria-label="Close">✕</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({ eyebrow, title, actions, children }: { eyebrow?: ReactNode; title: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <div className="mb-1 text-[12px] font-medium uppercase tracking-[0.14em] text-mute">{eyebrow}</div>}
        <h1 className="font-display text-4xl leading-tight text-ink">{title}</h1>
        {children}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

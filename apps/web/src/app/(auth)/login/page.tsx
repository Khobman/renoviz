"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { api, resetCache } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api("/auth/login", { method: "POST", json: { email: f.get("email"), password: f.get("password") } });
      await resetCache();
      router.replace("/");
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-5">
      <div>
        <h1 className="font-display text-4xl">Welcome back</h1>
        <p className="mt-1 text-sm text-mute">Sign in to your studio.</p>
      </div>
      <Field label="Email"><Input name="email" type="email" autoComplete="email" required /></Field>
      <Field label="Password"><Input name="password" type="password" autoComplete="current-password" required /></Field>
      <ErrorNote error={error} />
      <Button className="w-full" loading={busy}>Sign in</Button>
      <p className="text-sm text-mute">New here? <Link href="/signup" className="text-ink underline underline-offset-4">Create a company account</Link></p>
    </form>
  );
}

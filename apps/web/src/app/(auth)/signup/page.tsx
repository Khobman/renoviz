"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { api, resetCache } from "@/lib/api";

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError(null);
    try {
      await api("/auth/signup", { method: "POST", json: f });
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
        <h1 className="font-display text-4xl">Set up your studio</h1>
        <p className="mt-1 text-sm text-mute">Create a workspace for your renovation company.</p>
      </div>
      <Field label="Company name"><Input name="company_name" required minLength={2} placeholder="Northline Renovations" /></Field>
      <Field label="Your name"><Input name="full_name" required autoComplete="name" /></Field>
      <Field label="Work email"><Input name="email" type="email" required autoComplete="email" /></Field>
      <Field label="Password" hint="At least 10 characters."><Input name="password" type="password" required minLength={10} autoComplete="new-password" /></Field>
      <ErrorNote error={error} />
      <Button className="w-full" loading={busy}>Create workspace</Button>
      <p className="text-sm text-mute">Already have an account? <Link href="/login" className="text-ink underline underline-offset-4">Sign in</Link></p>
    </form>
  );
}

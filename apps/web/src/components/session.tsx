"use client";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { ApiError, api, useApi } from "@/lib/api";
import type { Role, Session } from "@/lib/types";
import { Spinner } from "./ui";

const Ctx = createContext<Session | null>(null);
const RANK: Record<Role, number> = { viewer: 0, designer: 1, admin: 2, owner: 3 };

export function SessionGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, error } = useApi<Session>("/auth/me", { shouldRetryOnError: false, revalidateOnFocus: false });
  useEffect(() => {
    if (error instanceof ApiError && error.status === 401) router.replace("/login");
  }, [error, router]);
  if (error && !(error instanceof ApiError && error.status === 401))
    return <div className="p-10 text-sm text-danger">Could not reach the API: {String(error.message)}</div>;
  if (!data)
    return <div className="flex h-screen items-center justify-center text-mute"><Spinner /></div>;
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionGate");
  return s;
}

export function useCan(min: Role) {
  return RANK[useSession().role] >= RANK[min];
}

export async function logout() {
  await api("/auth/logout", { method: "POST" });
  // Full reload clears every cached SWR response from the previous session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/login";
}

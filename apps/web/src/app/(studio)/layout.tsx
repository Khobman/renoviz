"use client";
import { SessionGate } from "@/components/session";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return <SessionGate>{children}</SessionGate>;
}

"use client";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/api";
import type { ModelRevision } from "@/lib/types";

// Three.js is client-only and heavy: load the studio bundle lazily, only on this route.
const Studio = dynamic(() => import("@/components/studio/studio").then((m) => m.Studio), {
  ssr: false,
  loading: () => <div className="flex h-screen items-center justify-center bg-studio text-sm text-[#888]">Loading 3D studio…</div>,
});

export default function StudioPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<ModelRevision>(`/model-revisions/${id}`);
  if (error) return <div className="flex h-screen items-center justify-center bg-studio text-sm text-[#e0a090]">{error.message}</div>;
  if (!data) return <div className="flex h-screen items-center justify-center bg-studio text-sm text-[#888]">Loading…</div>;
  if (!data.file) return <div className="flex h-screen items-center justify-center bg-studio text-sm text-[#888]">This revision has no geometry file.</div>;
  return <Studio key={data.id} rev={data} />;
}

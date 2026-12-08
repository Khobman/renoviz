"use client";
import { useParams } from "next/navigation";
import { PlanEditor } from "@/components/plan/plan-editor";
import { useApi } from "@/lib/api";
import type { ModelRevision } from "@/lib/types";

export default function PlanPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<ModelRevision>(`/model-revisions/${id}`);
  if (error) return <div className="flex h-screen items-center justify-center bg-studio text-sm text-[#e0a090]">{error.message}</div>;
  if (!data) return <div className="flex h-screen items-center justify-center bg-studio text-sm text-[#888]">Loading…</div>;
  if (!data.floorplan) return <div className="flex h-screen items-center justify-center bg-studio text-sm text-[#888]">This model was uploaded as a GLB and has no editable floor plan.</div>;
  return <PlanEditor key={data.id} rev={data} />;
}

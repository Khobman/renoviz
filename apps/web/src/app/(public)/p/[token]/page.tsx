"use client";
import { useParams } from "next/navigation";
import { ClientPresentation } from "@/components/client-presentation";

export default function PresentationPage() {
  const { token } = useParams<{ token: string }>();
  return <ClientPresentation token={token} />;
}

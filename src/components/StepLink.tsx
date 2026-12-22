"use client";
import Link, { useLinkStatus } from "next/link";

function Label({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return <span role="status">{pending ? "Abrindo…" : children}</span>;
}

// Link entre os passos iniciais: avisa na hora que o toque valeu, mesmo com o banco longe.
export function StepLink({ to, className, children }: { to: number; className?: string; children: React.ReactNode }) {
  return <Link className={className} href={`/comecar?p=${to}`}><Label>{children}</Label></Link>;
}

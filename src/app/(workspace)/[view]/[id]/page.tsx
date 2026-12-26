import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";
import { PROJECT_ID } from "@/lib/workspace-paths";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ view: string; id: string }> }): Promise<Metadata> {
  const { view, id } = await params;
  return view === "projects" && PROJECT_ID.test(id) ? {} : NOT_FOUND_METADATA;
}

// Deep link to a single project: /projects/<id>. The (workspace) layout renders
// the project workspace (or a friendly "not found" state if it was deleted).
export default async function ProjectPage({ params }: { params: Promise<{ view: string; id: string }> }) {
  const { view, id } = await params;
  if (view !== "projects" || !PROJECT_ID.test(id)) notFound();
  return null;
}

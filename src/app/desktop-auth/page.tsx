import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { DesktopHandoffClient } from "@/app/desktop-auth/handoff-client";

export const dynamic = "force-dynamic";
// The address of this page can hold a one-time sign-in code, so keep it out of search results and never
// send it along as a referrer to other pages.
export const metadata: Metadata = {
  title: "Signing in to Folio Desktop",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function DesktopAuthPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; flow?: string }>;
}) {
  const params = await searchParams;
  if (params.code && /^[a-f0-9]{64}$/.test(params.code)) {
    // Coming directly from desktop OAuth callback! No web session needed or created.
    return <DesktopHandoffClient directCode={params.code} />;
  }

  const user = await currentUser();
  if (!user) redirect("/login?next=/desktop-auth");
  return <DesktopHandoffClient name={user.name} />;
}

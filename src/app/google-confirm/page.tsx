import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { verifyState } from "@/lib/crypto";
import { GoogleConfirmClient } from "@/app/google-confirm/client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Connect Google Calendar — Folio",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

/** Names the Folio account that Google Calendar will be connected to, before anything is sent to Google. */
export default async function GoogleConfirmPage({ searchParams }: { searchParams: Promise<{ handoff?: string }> }) {
  const { handoff } = await searchParams;
  const payload = handoff ? verifyState(handoff) : null;
  const [account] = payload?.purpose === "google-connect" && typeof payload.uid === "string"
    ? await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, payload.uid)).limit(1)
    : [];
  return <GoogleConfirmClient handoff={account ? handoff! : null} name={account?.name ?? ""} email={account?.email ?? ""} />;
}

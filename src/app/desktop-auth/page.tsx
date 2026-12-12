import type { Metadata } from "next";
import { and, eq, gt, like } from "drizzle-orm";
import { db } from "@/db";
import { desktopAuthHandoffs, users } from "@/db/schema";
import { ensureSchema } from "@/db/migrate";
import { hashToken } from "@/lib/auth";
import { FLOW_SECRET, matchCode } from "@/lib/desktop-handoff";
import { DesktopHandoffClient } from "@/app/desktop-auth/handoff-client";

export const dynamic = "force-dynamic";
// The address of this page can hold a one-time sign-in code, so keep it out of search results and never
// send it along as a referrer to other sites.
export const metadata: Metadata = {
  title: "Signing in to Folio Desktop",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

/** The sign-in that is waiting for this person's approval, if the code is still good. */
async function pendingRequest(code: string) {
  if (!FLOW_SECRET.test(code)) return null;
  await ensureSchema();
  const [row] = await db
    .select({ destination: desktopAuthHandoffs.destination, name: users.name, email: users.email })
    .from(desktopAuthHandoffs)
    .innerJoin(users, eq(users.id, desktopAuthHandoffs.userId))
    .where(and(
      eq(desktopAuthHandoffs.tokenHash, hashToken(code)),
      like(desktopAuthHandoffs.destination, "desktop:pending:%"),
      gt(desktopAuthHandoffs.expiresAt, new Date()),
    ))
    .limit(1);
  return row ? { code, name: row.name, email: row.email, match: matchCode(row.destination.slice("desktop:pending:".length)) } : null;
}

export default async function DesktopAuthPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  return <DesktopHandoffClient request={code ? await pendingRequest(code) : null} />;
}

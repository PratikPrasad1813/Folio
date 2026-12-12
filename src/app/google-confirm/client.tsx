"use client";

import { useState } from "react";
import { AlertTriangle, CalendarDays, LoaderCircle } from "lucide-react";
import { Logo } from "@/components/ui";

/**
 * Shown in the system browser when Folio Desktop starts a Google Calendar connection.
 * The person checks that the Folio account named here is theirs before Google is opened.
 */
export function GoogleConfirmClient({ handoff, name, email }: { handoff: string | null; name: string; email: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(handoff ? "" : "This connection link has expired. Go back to Folio Desktop and choose Connect Google Calendar again.");
  const [cancelled, setCancelled] = useState(false);

  async function confirm() {
    if (!handoff) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/integrations/google/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handoff }),
      });
      const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !body.url) {
        setError(body.error || "Folio couldn’t start the connection. Please try again from Folio Desktop.");
        setBusy(false);
        return;
      }
      window.location.href = body.url;
    } catch {
      setError("Folio couldn’t reach the internet. Check your connection and try again.");
      setBusy(false);
    }
  }

  const ready = Boolean(handoff) && !cancelled;
  return (
    <main className="gcd-wrap">
      <section className={`gcd-card ${ready ? "" : "is-error"}`} aria-labelledby="gcd-title">
        <span className="gcd-logo"><Logo compact /></span>
        <span className="gcd-status" aria-hidden="true">{ready ? <CalendarDays size={22} /> : <AlertTriangle size={22} />}</span>
        <h1 id="gcd-title">{cancelled ? "Nothing was connected" : handoff ? "Connect Google Calendar to this Folio account?" : "This link has expired"}</h1>
        {ready && (
          <>
            <p><strong>{name || "Folio account"}</strong><br />{email}<br /><br />Google will ask you to choose which Google account to connect. If this is not your Folio account, or you did not just press Connect in the Folio app yourself, choose Cancel.</p>
            <button type="button" className="gcd-button" disabled={busy} onClick={() => void confirm()}>
              {busy ? <LoaderCircle size={15} className="gcd-spin" aria-hidden="true" /> : null}Continue to Google
            </button>
            <button type="button" className="gcd-link" disabled={busy} onClick={() => setCancelled(true)}>Cancel</button>
          </>
        )}
        {cancelled && <p>You can close this tab.</p>}
        {error && !cancelled && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Calendar, CheckCircle2 } from "lucide-react";
import { Spinner } from "@/components/ui";
import { useGoogleIntegration } from "@/components/integrations/google";
import { openGoogleConnectNotice } from "@/components/integrations/google-connect-notice";
import { CALENDAR_ACCESS, type CalendarAccess } from "@/lib/folio-ai/types";

const CHOICES: Record<CalendarAccess, { label: string; text: string }> = {
  off: { label: "Off", text: "Folio AI cannot see your calendar." },
  read: { label: "Read", text: "Folio AI can see your events and plan around them. It cannot change anything." },
  write: { label: "Read and write", text: "Folio AI can also add, move and delete events, for example when you ask it to plan your day. You see every change before it happens, and can undo events it added." },
};

async function readAccess(): Promise<CalendarAccess> {
  const response = await fetch("/api/ai/preferences", { cache: "no-store" });
  const body = (await response.json().catch(() => ({}))) as { preferences?: { calendarAccess?: CalendarAccess }; error?: string };
  if (!response.ok || !body.preferences) throw new Error(body.error || "Folio could not load this setting. Please try again.");
  return body.preferences.calendarAccess ?? "off";
}

/**
 * "Google Calendar" in AI Settings: what Folio AI may do with the person's calendar (Off, Read, or Read and write),
 * and whether the calendar is connected well enough for that choice.
 */
export function CalendarAccessPanel() {
  const { status, loading, setWriteEnabled, message } = useGoogleIntegration();
  const [access, setAccess] = useState<CalendarAccess | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setAccess(await readAccess());
      setError("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Folio could not load this setting. Please try again.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function choose(next: CalendarAccess) {
    const before = access;
    setAccess(next);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/ai/preferences", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ calendarAccess: next }) });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Folio could not save this setting. Please try again.");
    } catch (problem) {
      setAccess(before);
      setError(problem instanceof Error ? problem.message : "Folio could not save this setting. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const connected = status.connected && !status.needsReauth;
  const mayAskForWrite = access === "write" && connected && !status.canWrite;

  return (
    <section className="fa-settings-section fa-calendar-section" aria-label="Google Calendar">
      <h3><Calendar size={13} aria-hidden="true" /> Google Calendar <small>optional</small>{saving && <Spinner size={12} />}</h3>
      <p className="fa2-muted">Choose what Folio AI may do with your Google Calendar. It is off until you turn it on. With a cloud AI, the events of the coming week are sent to that AI with your message.</p>
      <div className="fa-calendar-choices" role="radiogroup" aria-label="What Folio AI may do with Google Calendar">
        {CALENDAR_ACCESS.map(value => (
          <label key={value} className={`fa-calendar-choice ${access === value ? "is-on" : ""}`}>
            <input type="radio" name="folio-calendar-access" value={value} checked={access === value} disabled={access === null || saving} onChange={() => void choose(value)} />
            <span><strong>{CHOICES[value].label}</strong><small>{CHOICES[value].text}</small></span>
          </label>
        ))}
      </div>

      {error && <p className="fa-test-result is-bad" role="alert"><AlertTriangle size={15} /><span>{error}</span></p>}
      {message?.tone === "error" && <p className="fa-test-result is-bad" role="alert"><AlertTriangle size={15} /><span>{message.text}</span></p>}

      {access && access !== "off" && !loading && (
        status.notConfigured ? (
          <p className="fa-test-result is-bad" role="status"><AlertTriangle size={15} /><span>{status.onThisComputer ? "This copy of Folio was built without a Google connection for this computer, so there is no calendar to use yet." : "Google Calendar is not set up on this Folio server yet, so there is no calendar to use."}</span></p>
        ) : status.needsReauth ? (
          <div className="fa-calendar-state">
            <p className="fa-test-result is-bad" role="status"><AlertTriangle size={15} /><span>{status.connectionError ?? "Google Calendar needs to be connected again."}</span></p>
            <button type="button" className="pj-btn is-primary is-sm" onClick={() => openGoogleConnectNotice({ write: access === "write", upgrade: true })}>Reconnect Google Calendar</button>
          </div>
        ) : !status.connected ? (
          <div className="fa-calendar-state">
            <p className="fa2-muted">Your Google Calendar is not connected yet.</p>
            <button type="button" className="pj-btn is-primary is-sm" onClick={() => openGoogleConnectNotice({ write: access === "write" })}><Calendar size={14} />Connect Google Calendar</button>
          </div>
        ) : mayAskForWrite ? (
          <div className="fa-calendar-state">
            <p className="fa-test-result is-bad" role="status"><AlertTriangle size={15} /><span>Your calendar is connected for reading only, so Folio AI cannot add events yet.</span></p>
            <button type="button" className="pj-btn is-primary is-sm" onClick={() => { void setWriteEnabled(true).then(result => { if (result.upgradeRequired) openGoogleConnectNotice({ write: true, upgrade: true }); }); }}>Allow adding events</button>
          </div>
        ) : (
          <p className="fa-test-result is-ok" role="status"><CheckCircle2 size={15} /><span>Connected{status.account?.email ? ` as ${status.account.email}` : ""}.</span></p>
        )
      )}
    </section>
  );
}

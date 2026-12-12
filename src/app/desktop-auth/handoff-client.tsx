"use client";

import "./desktop-auth.css";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertCircle, ArrowRight, Check, ExternalLink, Globe, LoaderCircle } from "lucide-react";

/**
 * The page the browser lands on after Google or GitHub confirmed someone for Folio Desktop.
 *
 * Nothing is signed in until the person approves here, after checking that the short code
 * matches the one in the app. Folio Desktop then signs in on its own, or through the
 * `folio://` link. This browser never gets a web session.
 */

type Phase = "ask" | "working" | "ready" | "cancelled" | "failed";

export interface PendingDesktopSignIn { code: string; name: string; email: string; match: string }

const SLOW_AFTER_MS = 6000;

function deepLinkFor(code: string) {
  return `folio://auth?code=${encodeURIComponent(code)}`;
}

function launch(link: string) {
  try {
    window.location.href = link;
  } catch {
    // The visible button still works if the browser refuses an automatic open.
  }
}

const EXPIRED = "This sign-in request has expired or was already used. Go back to Folio Desktop and start again.";

export function DesktopHandoffClient({ request }: { request: PendingDesktopSignIn | null }) {
  const [phase, setPhase] = useState<Phase>(request ? "ask" : "failed");
  const [error, setError] = useState(request ? "" : EXPIRED);
  const [slow, setSlow] = useState(false);
  const deepLink = request ? deepLinkFor(request.code) : "";

  async function answer(approve: boolean) {
    if (!request) return;
    setPhase("working");
    try {
      const response = await fetch("/api/auth/desktop/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: request.code, approve }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(body.error || "Something went wrong while preparing your sign-in. Please try again in a moment.");
        setPhase("failed");
        return;
      }
      if (!approve) {
        setPhase("cancelled");
        return;
      }
      setPhase("ready");
      launch(deepLink);
    } catch {
      setError("Folio couldn’t reach the internet. Check your connection, then try again from Folio Desktop.");
      setPhase("failed");
    }
  }

  // After a few seconds without the app taking over, point the person to the next step.
  useEffect(() => {
    if (phase !== "ready") return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const ready = phase === "ready";
  const failed = phase === "failed";
  const asking = phase === "ask" || phase === "working";

  return (
    <main className="dh-page">
      <svg className="dh-watermark" viewBox="0 0 33 35" fill="none" aria-hidden="true">
        <path className="dh-wm-ink" d="M6 6.5C6 3.46 8.46 1 11.5 1H27v9H15v7H6V6.5Z" />
        <path className="dh-wm-ink" d="M6 17h9v11.5a5.5 5.5 0 0 1-5.5 5.5H6V17Z" />
        <path className="dh-wm-leaf" d="M18 13h9v4.5a5.5 5.5 0 0 1-5.5 5.5H18V13Z" />
      </svg>

      <header className="dh-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="dh-icon" src="/folio-icon.png" alt="" width={40} height={40} />
        <span className="dh-wordmark">Folio</span>
        <span className="dh-pill">Desktop</span>
      </header>

      <section className="dh-stage" aria-labelledby="dh-title">
        <div className="dh-sheets">
          <i className="dh-sheet dh-sheet-back" aria-hidden="true" />
          <i className="dh-sheet dh-sheet-mid" aria-hidden="true" />
          <article className={`dh-card${failed ? " is-failed" : ""}`}>
            <div className={`dh-link${ready ? " is-ready" : ""}${failed ? " is-failed" : ""}`} aria-hidden="true">
              <span className="dh-tile"><Globe size={22} strokeWidth={1.7} /></span>
              <span className="dh-track"><i /><i /><i /></span>
              <span className="dh-tile dh-tile-app">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/folio-icon.png" alt="" width={34} height={34} />
                {ready && <b className="dh-badge"><Check size={11} strokeWidth={3} /></b>}
                {failed && <b className="dh-badge is-alert"><AlertCircle size={12} strokeWidth={2.6} /></b>}
                {phase === "working" && <b className="dh-badge is-busy"><LoaderCircle size={12} strokeWidth={2.6} className="dh-spin" /></b>}
              </span>
            </div>

            <p className="dh-eyebrow">
              {asking && "One more step"}
              {ready && (request ? `Signed in as ${request.name}` : "Signed in")}
              {phase === "cancelled" && "Nothing was signed in"}
              {failed && "Something went wrong"}
            </p>
            <h1 id="dh-title" className="dh-title">
              {asking && <>Sign in <em>Folio Desktop?</em></>}
              {ready && <>You’re <em>signed in.</em></>}
              {phase === "cancelled" && <>Request <em>cancelled.</em></>}
              {failed && <>We couldn’t <em>finish that.</em></>}
            </h1>

            <p className="dh-lead" role="status" aria-live="polite">
              {asking && request && <>The app will get full access to <strong>{request.email}</strong>. Check that Folio Desktop shows this code:</>}
              {ready && !slow && "Folio Desktop is opening on this computer. If your browser asks, choose Open Folio."}
              {ready && slow && "Folio Desktop hasn’t taken over yet. Switch to its window, or use the button below."}
              {phase === "cancelled" && "You can close this tab."}
              {failed && error}
            </p>

            {asking && request && (
              <>
                <p className="dh-code" aria-label={`Sign-in code ${request.match}`}>{request.match}</p>
                <div className="dh-actions">
                  <button type="button" className="dh-primary" disabled={phase === "working"} onClick={() => void answer(true)}>The code matches, sign in</button>
                  <button type="button" className="dh-secondary" disabled={phase === "working"} onClick={() => void answer(false)}>Cancel</button>
                </div>
                <p className="dh-warn">If you did not just press Google or GitHub in the Folio app yourself, or someone sent you a link or a code, choose <strong>Cancel</strong>.</p>
              </>
            )}

            {ready && (
              <>
                <a className="dh-primary" href={deepLink}>
                  <ExternalLink size={16} aria-hidden="true" /> Open Folio Desktop
                </a>
                <div className="dh-help">
                  <h2>Not opening?</h2>
                  <ul>
                    <li>Switch to the Folio Desktop window. It signs in on its own within a few seconds.</li>
                    <li>If your browser asked to open Folio, choose <strong>Open</strong>. Tick “Always allow” to skip this next time.</li>
                    <li>
                      Don’t have the app yet?{" "}
                      <Link href="/download" rel="noreferrer">Get Folio Desktop <ArrowRight size={12} aria-hidden="true" /></Link>
                    </li>
                  </ul>
                </div>
              </>
            )}

          </article>
        </div>
      </section>

      <footer className="dh-foot">
        {ready
          ? "This browser stays signed out. Only Folio Desktop is signed in. If the app opened, you can close this tab."
          : "No sign-in is handed to the app until you approve it, and nothing on your account changes."}
      </footer>
    </main>
  );
}

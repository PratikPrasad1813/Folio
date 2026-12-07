"use client";

import "./desktop-auth.css";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Check, ExternalLink, Globe, LoaderCircle } from "lucide-react";

/**
 * The page the browser lands on after signing in for Folio Desktop (Google, GitHub or email).
 *
 * Two ways in:
 *  - `directCode`: the desktop sign-in just finished in this browser. The one-time code is already in
 *    the address, no web session exists or is created, and the page only hands the code to the app.
 *  - no code: the person is already signed in to the web. A one-time code is requested from the server
 *    first (/api/auth/desktop/handoff), then handed to the app.
 *
 * Folio Desktop also checks for a finished sign-in on its own, so the app signs in even when the
 * browser cannot open the `folio://` link (for example when the app was started by hand).
 */

type Phase = "minting" | "ready" | "failed";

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

/** Turns a failed request into a sentence anyone can follow. */
function friendlyError(status: number | null, serverMessage: string) {
  if (status === 401) return { text: "Your sign-in has expired. Please sign in again, then come back to this page.", signIn: true };
  if (status === 403) return { text: "Folio couldn’t confirm this request came from you. Please close this tab and start again from Folio Desktop.", signIn: false };
  if (status === null) return { text: "Folio couldn’t reach the internet. Check your connection, then try again.", signIn: false };
  if (serverMessage && serverMessage.length <= 160) return { text: serverMessage, signIn: false };
  return { text: "Something went wrong while preparing your sign-in. Please try again in a moment.", signIn: false };
}

type HandoffResult = { code: string } | { error: { text: string; signIn: boolean } };

/** Asks the server for a one-time code for the signed-in web session. Never throws. */
async function requestHandoffCode(): Promise<HandoffResult> {
  try {
    const response = await fetch("/api/auth/desktop/handoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ destination: "/overview" }),
    });
    const body = (await response.json().catch(() => ({}))) as { code?: string; error?: string };
    if (!response.ok || !body.code) return { error: friendlyError(response.status, body.error ?? "") };
    return { code: body.code };
  } catch {
    return { error: friendlyError(null, "") };
  }
}

export function DesktopHandoffClient({ name, directCode }: { name?: string; directCode?: string }) {
  const [phase, setPhase] = useState<Phase>(directCode ? "ready" : "minting");
  const [deepLink, setDeepLink] = useState(directCode ? deepLinkFor(directCode) : "");
  const [error, setError] = useState({ text: "", signIn: false });
  const [slow, setSlow] = useState(false);
  const started = useRef(false);

  // Shows what the server answered and, when there is a code, opens the app with it.
  const applyResult = useCallback((result: HandoffResult) => {
    if ("code" in result) {
      const link = deepLinkFor(result.code);
      setDeepLink(link);
      setPhase("ready");
      launch(link);
    } else {
      setError(result.error);
      setPhase("failed");
    }
  }, []);

  function tryAgain() {
    setError({ text: "", signIn: false });
    setSlow(false);
    setPhase("minting");
    void requestHandoffCode().then(applyResult);
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (directCode) launch(deepLinkFor(directCode));
    else void requestHandoffCode().then(applyResult);
  }, [directCode, applyResult]);

  // After a few seconds without the app taking over, point the person to the next step.
  useEffect(() => {
    if (phase !== "ready") return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const ready = phase === "ready";
  const failed = phase === "failed";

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
                {phase === "minting" && <b className="dh-badge is-busy"><LoaderCircle size={12} strokeWidth={2.6} className="dh-spin" /></b>}
              </span>
            </div>

            <p className="dh-eyebrow">
              {phase === "minting" && "One moment"}
              {ready && (name ? `Signed in as ${name}` : "Signed in")}
              {failed && "Something went wrong"}
            </p>
            <h1 id="dh-title" className="dh-title">
              {phase === "minting" && <>Getting <em>Folio Desktop</em> ready</>}
              {ready && <>You’re <em>signed in.</em></>}
              {failed && <>We couldn’t <em>finish that.</em></>}
            </h1>

            <p className="dh-lead" role="status" aria-live="polite">
              {phase === "minting" && "We’re creating a secure, one-time sign-in for the app. This takes a few seconds."}
              {ready && !slow && "Folio Desktop is opening on this computer. If your browser asks, choose Open Folio."}
              {ready && slow && "Folio Desktop hasn’t taken over yet. Switch to its window, or use the button below."}
              {failed && error.text}
            </p>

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

            {failed && (
              <div className="dh-actions">
                <button type="button" className="dh-primary" onClick={tryAgain}>Try again</button>
                {error.signIn && <Link className="dh-secondary" href="/login?next=/desktop-auth">Sign in again</Link>}
              </div>
            )}
          </article>
        </div>
      </section>

      <footer className="dh-foot">
        {failed
          ? "No sign-in was handed to the app, and nothing on your account was changed."
          : directCode
            ? "This browser stays signed out. Only Folio Desktop is signed in. If the app opened, you can close this tab."
            : "You’re also signed in to Folio on the web in this browser. If the app opened, you can close this tab."}
      </footer>
    </main>
  );
}

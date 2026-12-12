"use client";
import { useEffect, useRef } from "react";

/**
 * The Cloudflare "are you a person?" box for the sign-up form. It loads Cloudflare's script
 * only when a site key is set, and reports a token (or "" when it expires or fails).
 * `resetKey` changes after a failed attempt so a fresh check is shown.
 */
type TurnstileApi = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
};
declare global { interface Window { turnstile?: TurnstileApi; } }

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    const script = existing ?? Object.assign(document.createElement("script"), { src: SCRIPT_SRC, async: true, defer: true });
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("blocked")), { once: true });
    if (!existing) document.head.appendChild(script);
  });
}

export function TurnstileBox({ siteKey, resetKey, onToken, onProblem }: { siteKey: string; resetKey: number; onToken: (token: string) => void; onProblem: (message: string) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const callbacks = useRef({ onToken, onProblem });
  useEffect(() => { callbacks.current = { onToken, onProblem }; });

  useEffect(() => {
    let cancelled = false;
    loadScript().then(() => {
      if (cancelled || !holder.current || !window.turnstile) return;
      widget.current = window.turnstile.render(holder.current, {
        sitekey: siteKey,
        theme: "auto",
        callback: (token: string) => callbacks.current.onToken(token),
        "expired-callback": () => callbacks.current.onToken(""),
        "error-callback": () => { callbacks.current.onToken(""); callbacks.current.onProblem("The quick check couldn’t load. Please reload the page and try again."); },
      });
    }).catch(() => callbacks.current.onProblem("The quick check couldn’t load. If you use an ad blocker or a strict privacy setting, allow challenges.cloudflare.com, then reload the page."));
    return () => {
      cancelled = true;
      if (widget.current && window.turnstile) { try { window.turnstile.remove(widget.current); } catch { /* already gone */ } }
      widget.current = null;
    };
  }, [siteKey]);

  useEffect(() => {
    if (resetKey > 0 && widget.current && window.turnstile) { try { window.turnstile.reset(widget.current); } catch { /* already gone */ } }
  }, [resetKey]);

  return <div ref={holder} className="auth-turnstile" aria-label="Quick check to show you are a person" />;
}

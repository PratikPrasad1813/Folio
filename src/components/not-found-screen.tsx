"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, LayoutDashboard } from "lucide-react";
import { StatusShell } from "@/components/status-shell";

/** The help pages are part of the website only. */
const HAS_HELP_PAGES = process.env.NEXT_PUBLIC_DESKTOP_BUILD !== "1";

export function NotFoundScreen() {
  // Read after the page is on screen: a prebuilt copy of this page does not know the address yet.
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const read = window.setTimeout(() => setAsked(window.location.pathname), 0);
    return () => window.clearTimeout(read);
  }, []);

  function goBack() {
    if (window.history.length > 1) window.history.back();
    else window.location.assign("/overview");
  }

  return (
    <StatusShell>
      <section className="sp-panel" aria-labelledby="sp-title">
        <div className="sp-code" aria-hidden="true">
          <span>4</span>
          <svg viewBox="0 0 33 35" fill="none">
            <path d="M6 6.5C6 3.46 8.46 1 11.5 1H27v9H15v7H6V6.5Z" fill="currentColor" />
            <path d="M6 17h9v11.5a5.5 5.5 0 0 1-5.5 5.5H6V17Z" fill="currentColor" />
            <path className="sp-code-accent" d="M18 13h9v4.5a5.5 5.5 0 0 1-5.5 5.5H18V13Z" />
          </svg>
          <span>4</span>
        </div>
        <p className="sp-eyebrow">Page not found</p>
        <h1 id="sp-title">We can’t find that page</h1>
        <p className="sp-text">The address may have a typing mistake, or the page has been moved or deleted. Your projects and tasks are safe.</p>
        {asked && <p className="sp-asked">You asked for <code>{asked}</code></p>}
        <div className="sp-actions">
          {/* Full page loads: the workspace is set up again from the start. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="sp-button is-primary" href="/overview"><LayoutDashboard size={16} aria-hidden="true" />Go to Overview</a>
          <button type="button" className="sp-button" onClick={goBack}><ArrowLeft size={16} aria-hidden="true" />Go back</button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          {HAS_HELP_PAGES && <a className="sp-button" href="/docs"><BookOpen size={16} aria-hidden="true" />Help pages</a>}
        </div>
      </section>
    </StatusShell>
  );
}

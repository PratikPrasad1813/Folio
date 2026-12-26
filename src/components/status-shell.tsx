"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { paintSavedTheme } from "@/components/theme-toggle";
import { Logo } from "@/components/ui";

/** The frame of a whole-window message page (page not found, something broke): Folio's logo, then the message. */
export function StatusShell({ children }: { children: ReactNode }) {
  useLayoutEffect(() => paintSavedTheme(), []);
  return (
    <div className="sp">
      <header className="sp-top">
        {/* A full page load on purpose: after a broken or unknown page, start clean. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" aria-label="Folio home"><Logo /></a>
      </header>
      <main className="sp-main">{children}</main>
    </div>
  );
}

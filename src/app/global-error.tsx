"use client";

import { describeError } from "@/lib/friendly-errors";

/* Its own colours, following the computer's light or dark setting. */
const STYLES = `
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; box-sizing: border-box; background: #f6f5f3; color: #27231e; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { width: 100%; max-width: 480px; box-sizing: border-box; background: #fff; border: 1px solid #e7e3dc; border-radius: 18px; padding: 30px 28px; }
  button { padding: 10px 18px; border-radius: 10px; border: 1px solid #dad6cf; background: #fff; color: #27231e; font: inherit; font-weight: 600; cursor: pointer; }
  button.ge-primary { border-color: #27231e; background: #27231e; color: #fff; }
  .ge-brand { margin: 0 0 18px; font-size: 26px; font-weight: 750; letter-spacing: -1px; }
  .ge-brand span { color: #e89d01; }
  .ge-ref { margin: 18px 0 0; font-size: 12px; color: #6b6760; }
  @media (prefers-color-scheme: dark) {
    body { background: #08090a; color: #e6e7e9; }
    main { background: #101112; border-color: #212227; }
    button { background: #151619; border-color: #2b2d33; color: #e6e7e9; }
    button.ge-primary { border-color: #e9eaec; background: #e9eaec; color: #0b0c10; }
    .ge-ref { color: #8f9298; }
  }
`;

/**
 * Used only when the root layout itself fails, so nothing else (fonts, theme,
 * global CSS) can be relied on: this screen is fully self-contained.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const friendly = describeError(error);
  return (
    <html lang="en">
      <head>
        <title>Something went wrong · folio</title>
        <style>{STYLES}</style>
      </head>
      <body>
        <main role="alert">
          <p className="ge-brand">folio<span>.</span></p>
          <h1 style={{ margin: "0 0 10px", fontSize: 24 }}>{friendly.title}</h1>
          <p style={{ margin: "0 0 20px", fontSize: 15, lineHeight: 1.6 }}>{friendly.message}</p>
          <p style={{ margin: "0 0 20px", fontSize: 14, lineHeight: 1.6 }}>Press “Try again”. If that does not help, press “Reload Folio”, or close Folio completely and open it again.</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={reset} className="ge-primary">Try again</button>
            <button type="button" onClick={() => window.location.reload()}>Reload Folio</button>
          </div>
          {error.digest && <p className="ge-ref">Reference for support: {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}

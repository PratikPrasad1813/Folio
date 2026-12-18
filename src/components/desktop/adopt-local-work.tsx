"use client";

/**
 * Shown once after signing in to an account on a computer where someone used Folio as a "local user" first:
 * it asks whether to add that work to the account. Nothing is moved unless the person says yes.
 */
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { adoptLocalWork, adoptionAnswered, answerAdoption, countLocalWork } from "@/lib/desktop/local-user";

export function AdoptLocalWork({ accountUserId }: { accountUserId: string }) {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (await adoptionAnswered(accountUserId)) return;
        const found = await countLocalWork();
        if (!cancelled) setCount(found);
      } catch {
        // The offer is a convenience: if it cannot be worked out, nothing is asked and nothing is moved.
      }
    })();
    return () => { cancelled = true; };
  }, [accountUserId]);

  if (count === 0) return null;

  async function add() {
    setBusy(true); setError("");
    try {
      await adoptLocalWork(accountUserId);
      await answerAdoption(accountUserId);
      // The workspace reads from the local database, so it is simply opened again to show the added work.
      window.location.reload();
    } catch {
      setError("Folio could not add all of your work to the account. Your work is safe on this computer, and anything already added is kept. Please try again.");
      setBusy(false);
    }
  }

  async function keep() {
    setBusy(true);
    try { await answerAdoption(accountUserId); } catch { /* asked again next time */ }
    setCount(0);
  }

  return (
    <div className="adopt-scrim" role="presentation">
      <style>{css}</style>
      <div className="adopt-card" role="dialog" aria-modal="true" aria-labelledby="adopt-title">
        <h2 id="adopt-title">Add your work on this computer to your account?</h2>
        <p>
          Before you signed in, you used Folio on this computer only. It has {count} {count === 1 ? "item" : "items"} of your work
          (projects, tasks, ideas and so on).
        </p>
        <ul>
          <li><strong>Add it</strong> and it becomes part of your account, so it syncs with the Folio website and your other computers.</li>
          <li><strong>Keep it here</strong> and it stays on this computer only. You can still open it any time by choosing “Folio local user” on the sign-in screen.</li>
        </ul>
        {error && <p className="adopt-error" role="alert">{error}</p>}
        <div className="adopt-actions">
          <button type="button" className="adopt-secondary" disabled={busy} onClick={() => void keep()}>Keep it on this computer only</button>
          <button type="button" className="adopt-primary" disabled={busy} onClick={() => void add()}>{busy ? <Loader2 size={15} className="adopt-spin" /> : null}Add to my account</button>
        </div>
      </div>
    </div>
  );
}

const css = `
.adopt-scrim{position:fixed;inset:0;z-index:3000;display:grid;place-items:center;padding:20px;background:rgba(12,9,18,.58);backdrop-filter:blur(3px)}
.adopt-card{width:min(480px,100%);max-height:calc(100vh - 40px);overflow:auto;padding:24px 24px 20px;border-radius:16px;background:var(--bg-panel,#fff);color:var(--text-primary,#241d2c);box-shadow:0 30px 70px -24px rgba(0,0,0,.6);font:400 14px/1.55 var(--font-ui,system-ui,sans-serif)}
[data-theme="dark"] .adopt-card{background:var(--bg-panel,#17131d);color:var(--text-primary,#efe9f7)}
.adopt-card h2{margin:0 0 8px;font-size:19px;line-height:1.25}
.adopt-card p{margin:0 0 10px}
.adopt-card ul{margin:0 0 14px;padding-left:18px;display:grid;gap:6px}
.adopt-error{color:#b3223f}
.adopt-actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end}
.adopt-actions button{display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:0 16px;border-radius:10px;font:inherit;font-weight:600;cursor:pointer}
.adopt-primary{border:0;background:#5a4ecd;color:#fff}
.adopt-secondary{border:1px solid currentColor;background:transparent;color:inherit;opacity:.85}
.adopt-actions button:disabled{opacity:.6;cursor:not-allowed}
.adopt-actions button:focus-visible{outline:2px solid #7456d0;outline-offset:2px}
.adopt-spin{animation:adopt-spin 1s linear infinite}
@keyframes adopt-spin{to{transform:rotate(360deg)}}
@media (max-width:480px){.adopt-actions{flex-direction:column-reverse}.adopt-actions button{justify-content:center}}
`;

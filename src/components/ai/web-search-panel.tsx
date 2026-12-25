"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Eye, EyeOff, Globe, ShieldCheck, Trash2 } from "lucide-react";
import { Spinner } from "@/components/ui";
import { fetchSearchKeyStatus, removeSearchKey, saveSearchKey, type SearchKeyStatus } from "@/lib/folio-ai/byok-provider";
import { maskedKey } from "@/lib/folio-ai/key-rules";
import { cleanSearchKey, SEARCH_PROVIDER_IDS, SEARCH_PROVIDERS, searchKeyProblem, type SearchProviderId } from "@/lib/folio-ai/web-search";

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : "Folio could not do that. Please try again.";
  return message.length > 300 ? `${message.slice(0, 297)}…` : message;
}

/**
 * "Web search" in AI Settings: the person's own Tavily or Brave Search key, so Folio AI can look things up.
 * The key is sealed on Folio's server for an account, or kept on this computer in the desktop app when Folio AI is
 * written here (see the routes in /api/ai/search-key and local-api/search-key.ts). It is never shown again.
 */
export function WebSearchPanel() {
  const [status, setStatus] = useState<SearchKeyStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [provider, setProvider] = useState<SearchProviderId>("tavily");
  const [apiKey, setApiKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [keyVisible, setKeyVisible] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "remove">("");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const next = await fetchSearchKeyStatus();
      setStatus(next);
      setLoadError("");
      if (next.saved) setProvider(next.saved.provider);
    } catch (problem) {
      setLoadError(messageOf(problem));
    }
  }, []);

  // The answer depends on whether Folio AI is written on this computer (a model on this computer, or a local user), so it is asked again when the panel opens.
  useEffect(() => { void load(); }, [load]);

  const meta = SEARCH_PROVIDERS[provider];
  const saved = status?.saved ?? null;
  const savedHere = saved?.provider === provider;
  const showKeyInput = !savedHere || replacing;
  const blocked = status ? !status.vaultReady : false;
  const working = busy !== "";

  async function save() {
    const key = cleanSearchKey(apiKey);
    const problem = searchKeyProblem(provider, key);
    if (problem) { setError(problem); return; }
    setBusy("save"); setError(""); setDone("");
    try {
      setStatus(await saveSearchKey({ provider, apiKey: key }));
      setApiKey(""); setReplacing(false); setKeyVisible(false);
      setDone(`${meta.label} works and your key is saved. Folio AI can now search the web when you ask about something current.`);
    } catch (problem2) {
      setError(messageOf(problem2));
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    setBusy("remove"); setError(""); setDone("");
    try {
      setStatus(await removeSearchKey());
      setApiKey(""); setReplacing(false);
      setDone("Your search key was removed. Folio AI no longer searches the web.");
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="fa-settings-section fa-search-section" aria-label="Web search">
      <h3><Globe size={13} aria-hidden="true" /> Web search <small>optional</small></h3>
      <p className="fa2-muted">
        Let Folio AI look things up on the web, such as news, prices or opening hours. You bring your own search key, the same way you bring your own AI key.
        Only the words to search for are sent to the search service, never your projects, chats or files.
      </p>
      {loadError && <p className="form-error" role="alert">{loadError}</p>}
      {blocked && <p className="form-error" role="alert">{status?.vaultMessage}</p>}

      <div className="fa2-provider-grid" role="group" aria-label="Search service">
        {SEARCH_PROVIDER_IDS.map(id => (
          <button key={id} type="button" className={`fa2-provider ${provider === id ? "is-on" : ""}`} aria-pressed={provider === id} disabled={working} onClick={() => { setProvider(id); setApiKey(""); setError(""); setDone(""); setReplacing(false); }}>
            <Globe size={16} aria-hidden="true" />
            <span>{SEARCH_PROVIDERS[id].label}</span>
            {saved?.provider === id ? <CheckCircle2 size={12} aria-label="key saved" /> : null}
          </button>
        ))}
      </div>
      <p className="fa2-muted">{meta.plan}</p>

      {showKeyInput ? (
        <label className="fa-settings-field"><span>Search key · {meta.keyHint}</span>
          <span className="fa-key-input">
            <input type={keyVisible ? "text" : "password"} value={apiKey} autoComplete="off" spellCheck={false} placeholder={`Paste your ${meta.label} key`} aria-label={`${meta.label} search key`} onChange={event => { setApiKey(event.target.value); setError(""); setDone(""); }} />
            <button type="button" className="pj-btn is-secondary is-sm" aria-label={keyVisible ? "Hide search key" : "Show search key"} onClick={() => setKeyVisible(value => !value)}>{keyVisible ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          </span>
        </label>
      ) : (
        <div className="fa-settings-field"><span>Search key</span>
          <span className="fa-key-input">
            <span className="fa-key-saved" aria-label={`Saved ${meta.label} key ending in ${saved?.last4}`}><ShieldCheck size={14} />{maskedKey(saved?.last4 ?? "")}<small>saved &amp; protected</small></span>
            <button type="button" className="pj-btn is-secondary is-sm" onClick={() => { setReplacing(true); setDone(""); }}>Replace key</button>
          </span>
        </div>
      )}

      <p className="fa-key-help"><ExternalLink size={13} /><span>
        Get a key at <a href={meta.keyUrl} target="_blank" rel="noreferrer">{meta.label}</a>. {status?.onThisComputer
          ? `Your key stays on this computer, in its password store where there is one. It is sent only to ${meta.label}, never to Folio. It is used when Folio AI is written on this computer.${status.vaultMessage ? ` ${status.vaultMessage}` : ""}`
          : `Folio encrypts your key (AES-256-GCM) on its server and never shows it again, only its last four characters. It is used only to search for the words Folio AI asks about.`}
      </span></p>

      {done && <p className="fa-test-result is-ok" role="status"><CheckCircle2 size={15} /><span>{done}</span></p>}
      {error && <p className="fa-test-result is-bad" role="alert"><AlertTriangle size={15} /><span>{error}</span></p>}

      <div className="fa-settings-actions">
        {saved && <button type="button" className="pj-btn is-ghost is-sm" disabled={working} onClick={() => void remove()}>{busy === "remove" ? <Spinner size={13} /> : <Trash2 size={14} />}Remove search key</button>}
        {showKeyInput && <button type="button" className="pj-btn is-primary is-sm" disabled={working || blocked || !status || !apiKey.trim()} onClick={() => void save()}>{busy === "save" ? <Spinner size={13} /> : <Globe size={14} />}Save and test</button>}
      </div>
    </section>
  );
}

"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, ExternalLink, Eye, EyeOff, KeyRound, Play, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { Modal, Spinner } from "@/components/ui";
import { ModelBadges } from "@/components/ai/model-badges";
import { OnDevicePanel } from "@/components/ai/on-device-panel";
import { WebSearchPanel } from "@/components/ai/web-search-panel";
import { CalendarAccessPanel } from "@/components/ai/calendar-access-panel";
import { ProviderLogo } from "@/components/ai/provider-logo";
import { isLocalMode } from "@/lib/desktop/local-mode";
import { isDesktopRuntime } from "@/lib/desktop/runtime";
import {
  fetchAIKeyStatus, listAIModels, providerOptions, removeAIKey, saveAIKey, testAIKey,
  type AIConnectionTest, type AIKeyStatus,
} from "@/lib/folio-ai/byok-provider";
import { apiKeyProblem, cleanApiKey, maskedKey } from "@/lib/folio-ai/key-rules";
import type { ModelInfo } from "@/lib/folio-ai/model-info";
import { BYOK_PROVIDERS, isOnDeviceProviderId, type BYOKProviderId, type BYOKProviderMeta } from "@/lib/folio-ai/provider-catalog";

function modelFor(status: AIKeyStatus | null, provider: BYOKProviderId): string {
  return status?.keys.find(key => key.provider === provider)?.model || BYOK_PROVIDERS[provider].defaultModel;
}

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : "Folio AI ran into a problem. Please try again.";
  return message.length > 300 ? `${message.slice(0, 297)}…` : message;
}

export function AISettingsModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const listId = useId();
  const onThisComputer = isLocalMode();
  const [status, setStatus] = useState<AIKeyStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [provider, setProvider] = useState<BYOKProviderId>("anthropic");
  const [apiKey, setApiKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [model, setModel] = useState(BYOK_PROVIDERS.anthropic.defaultModel);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [keyVisible, setKeyVisible] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "test" | "models" | "remove">("");
  const [test, setTest] = useState<AIConnectionTest | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  // Which provider the screen shows now, so a slow answer for another one is ignored.
  const shown = useRef(provider);

  const option = BYOK_PROVIDERS[provider];
  const local = Boolean(option.local);
  const saved = status?.keys.find(key => key.provider === provider) ?? null;
  const showKeyInput = !local && (!saved || replacing);
  const vaultBlocked = status ? !status.vaultReady : false;
  const canAsk = local || Boolean(saved) || Boolean(apiKey.trim());
  const chosen = models?.find(item => item.id === model.trim()) ?? null;
  const all = providerOptions();
  const recommended = all.find(item => item.recommendation);
  const onDeviceActive = Boolean(status?.active && isOnDeviceProviderId(status.active.provider));
  const showOnDevice = isDesktopRuntime();

  /** The live list: what the provider offers for this key today. */
  const loadModels = useCallback(async (target: BYOKProviderId, options: { apiKey?: string; fresh?: boolean; announce?: boolean } = {}) => {
    setBusy("models"); setError(""); setNotice("");
    try {
      const list = await listAIModels({ provider: target, apiKey: options.apiKey, fresh: options.fresh });
      if (shown.current !== target) return;
      setModels(list);
      // An app on this computer has no usual model: the first one it holds is picked.
      if (BYOK_PROVIDERS[target].local) setModel(current => current || (list[0]?.id ?? ""));
      if (!list.length) {
        setNotice(BYOK_PROVIDERS[target].local ? `${BYOK_PROVIDERS[target].shortLabel} has no chat models yet. Download one in ${BYOK_PROVIDERS[target].shortLabel}, then press “Refresh list”.` : "The provider listed no chat models for this key.");
      } else if (options.announce) {
        setNotice(`${list.length} model${list.length === 1 ? "" : "s"} available, newest first. Start typing in the Model box to pick one.`);
      }
    } catch (failure) {
      if (shown.current === target) setError(messageOf(failure));
    } finally {
      if (shown.current === target) setBusy("");
    }
  }, []);

  const show = useCallback((target: BYOKProviderId, next: AIKeyStatus | null) => {
    shown.current = target;
    setProvider(target);
    setApiKey("");
    setReplacing(false);
    setKeyVisible(false);
    setModel(modelFor(next, target));
    setModels(null);
    setTest(null);
    setNotice("");
    setError("");
    setBusy("");
    if (BYOK_PROVIDERS[target].local || next?.keys.some(key => key.provider === target)) void loadModels(target);
  }, [loadModels]);

  useEffect(() => {
    let cancelled = false;
    fetchAIKeyStatus()
      .then(next => {
        if (cancelled) return;
        setStatus(next);
        // An on-computer model has no key form, so the provider list below starts on the usual first choice.
        const first = next.active?.provider;
        show(first && !isOnDeviceProviderId(first) ? first : "anthropic", next);
      })
      .catch(failure => { if (!cancelled) setLoadError(messageOf(failure)); });
    return () => { cancelled = true; };
  }, [show]);

  /** The key problem to show, or null. Only a key that is being typed in needs checking. */
  function keyProblem(): string | null {
    return showKeyInput ? apiKeyProblem(provider, apiKey) : null;
  }

  const typedKey = () => (showKeyInput ? cleanApiKey(apiKey) : undefined);
  const wantedModel = () => model.trim() || option.defaultModel;

  async function runTest() {
    const problem = keyProblem() ?? (wantedModel() ? null : "Choose a model first.");
    if (problem) { setError(problem); return; }
    setBusy("test"); setError(""); setNotice(""); setTest(null);
    try {
      setTest(await testAIKey({ provider, model: wantedModel(), apiKey: typedKey() }));
    } catch (failure) {
      setTest({ ok: false, code: "error", message: messageOf(failure) });
    } finally {
      setBusy("");
    }
  }

  function refreshModels() {
    const problem = keyProblem();
    if (problem) { setError(problem); return; }
    void loadModels(provider, { apiKey: typedKey(), fresh: true, announce: true });
  }

  async function save() {
    const problem = keyProblem() ?? (wantedModel() ? null : "Choose a model first.");
    if (problem) { setError(problem); return; }
    setBusy("save"); setError("");
    try {
      await saveAIKey({ provider, apiKey: typedKey(), model: wantedModel(), makeActive: true });
      onSaved();
      onClose();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy("");
    }
  }

  async function removeKey() {
    setBusy("remove"); setError("");
    try {
      await removeAIKey(provider);
      onSaved();
      onClose();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy("");
    }
  }

  /** Something changed outside the key form (a model on this computer was switched on or off): tell the chat and look again. */
  function refreshStatus() {
    onSaved();
    fetchAIKeyStatus().then(setStatus).catch(() => { /* the screen keeps what it had */ });
  }

  const suggestions = models?.length ? models : option.models;
  const working = busy !== "" && busy !== "models";

  const tile = (item: BYOKProviderMeta) => (
    <button key={item.id} type="button" className={`fa2-provider ${provider === item.id ? "is-on" : ""}`} aria-pressed={provider === item.id} onClick={() => { if (item.id !== provider) show(item.id, status); }}>
      <ProviderLogo provider={item.id} size={22} />
      <span>{item.shortLabel}</span>
      {status?.keys.some(key => key.provider === item.id) ? <Check size={12} aria-label={item.local ? "set up" : "key saved"} /> : null}
    </button>
  );

  return (
    <Modal title="AI Settings" subtitle={showOnDevice ? "Folio AI runs on this computer, or on your own API key. Folio never has a shared key." : "Folio AI runs on your own API key — Folio never has a shared key."} onClose={onClose} className="fa-settings-modal">
      <div className="fa-settings-body">
        {loadError && <p className="form-error" role="alert">{loadError}</p>}
        {vaultBlocked && <p className="form-error" role="alert">{status?.vaultMessage}</p>}
        {!vaultBlocked && onThisComputer && (
          <p className="fa-key-notice" role="note">
            You use Folio on this computer only. Your key is kept in this computer’s own password store and Folio AI talks to the provider directly,
            so Folio’s servers never see your key or your chats. Each request also carries a short summary of your workspace (project names, task titles and similar) so the AI can help, and that goes to the provider you chose.{status?.vaultMessage ? ` ${status.vaultMessage}` : ""}
          </p>
        )}
        {showOnDevice && <OnDevicePanel onSaved={refreshStatus} onClose={onClose} />}
        {onDeviceActive && <p className="fa-key-notice" role="note">Folio AI is using the model on this computer. Saving a key below switches to that provider instead.</p>}
        {recommended?.recommendation && (
          <aside className="fa2-recommend" aria-label={`Folio recommends ${recommended.shortLabel}`}>
            <div className="fa2-recommend-head">
              <ProviderLogo provider={recommended.id} size={22} />
              <strong>Folio recommends {recommended.shortLabel}</strong>
              {provider !== recommended.id && <button type="button" className="pj-btn is-secondary is-sm" onClick={() => show(recommended.id, status)}>Use {recommended.shortLabel}</button>}
            </div>
            <ul>{recommended.recommendation.points.map(point => <li key={point}><Check size={12} aria-hidden="true" />{point}</li>)}</ul>
            <p>
              Good to know: {recommended.recommendation.privacyNote}{" "}
              <a href={recommended.recommendation.privacyUrl} target="_blank" rel="noreferrer">Privacy policy</a>
              {" · "}
              <a href={recommended.recommendation.pricingUrl} target="_blank" rel="noreferrer">Prices</a>
            </p>
          </aside>
        )}
        <section className="fa-settings-section"><h3>Provider</h3>
          <div className="fa2-provider-grid">{all.filter(item => !item.local).map(tile)}</div>
          {onThisComputer && (
            <>
              <h3>On this computer <small>optional</small></h3>
              <p className="fa2-muted">Ollama and LM Studio are free apps that run AI models on your own computer, even without internet. You do not need them: Folio AI works with any provider above.</p>
              <div className="fa2-provider-grid">{all.filter(item => item.local).map(tile)}</div>
            </>
          )}

          {local ? (
            <p className="fa-key-help"><ExternalLink size={13} /><span>No key needed. Install it from <a href={option.keyUrl} target="_blank" rel="noreferrer">{option.keyLabel}</a>, download a model and keep it running. Your messages never leave this computer.{provider === "ollama" ? " For long chats, raise the context length in Ollama’s settings." : ""}</span></p>
          ) : showKeyInput ? (
            <label className="fa-settings-field"><span>API key · {option.keyHint}</span>
              <span className="fa-key-input">
                <input type={keyVisible ? "text" : "password"} value={apiKey} autoComplete="off" spellCheck={false} placeholder="Paste your API key" aria-label="API key" onChange={event => { setApiKey(event.target.value); setError(""); setTest(null); }} />
                <button type="button" className="pj-btn is-secondary is-sm" aria-label={keyVisible ? "Hide API key" : "Show API key"} onClick={() => setKeyVisible(value => !value)}>{keyVisible ? <EyeOff size={14} /> : <Eye size={14} />}</button>
              </span>
            </label>
          ) : (
            <div className="fa-settings-field"><span>API key</span>
              <span className="fa-key-input">
                <span className="fa-key-saved" aria-label={`Saved ${option.shortLabel} key ending in ${saved?.last4}`}><ShieldCheck size={14} />{maskedKey(saved?.last4 ?? "")}<small>saved &amp; protected</small></span>
                <button type="button" className="pj-btn is-secondary is-sm" onClick={() => { setReplacing(true); setTest(null); }}>Replace key</button>
              </span>
            </div>
          )}

          <label className="fa-settings-field"><span>Model</span>
            <span className="fa-key-input">
              <input list={listId} value={model} spellCheck={false} autoComplete="off" aria-label="AI model" placeholder={local ? "Choose a downloaded model" : option.defaultModel} onChange={event => { setModel(event.target.value); setTest(null); }} />
              <button type="button" className="pj-btn is-secondary is-sm fa-wide-btn" disabled={busy !== "" || vaultBlocked || !canAsk} onClick={refreshModels}>{busy === "models" ? <Spinner size={13} /> : <RotateCcw size={13} />}Refresh list</button>
            </span>
            <datalist id={listId}>{suggestions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</datalist>
          </label>
          {chosen && <ModelBadges model={chosen} words />}
          {chosen?.retiring && <p className="fa-test-result is-bad" role="status"><AlertTriangle size={15} /><span>{option.shortLabel} is retiring this model. Pick a newer one from the list.</span></p>}

          {!local && (
            <p className="fa-key-help"><ExternalLink size={13} /><span>
              Get a key at <a href={option.keyUrl} target="_blank" rel="noreferrer">{option.keyLabel}</a>. {onThisComputer
                ? `Your key stays on this computer, in its password store where there is one. It is sent only to ${option.shortLabel}, never to Folio.`
                : `Folio encrypts your key (AES-256-GCM) on its server and never shows it again — only its last four characters. It is used only to send your own requests to ${option.shortLabel}.`}
            </span></p>
          )}
          {notice && <p className="fa-key-notice" role="status">{notice}</p>}
          {test && (test.ok
            ? <p className="fa-test-result is-ok" role="status"><CheckCircle2 size={15} /><span>Works. {option.shortLabel} answered in {(test.latencyMs / 1000).toFixed(1)} s using {test.model}.</span></p>
            : <p className="fa-test-result is-bad" role="alert"><AlertTriangle size={15} /><span>{test.message}</span></p>)}
          {error && <p className="form-error" role="alert">{error}</p>}
        </section>
        <div className="fa-settings-actions">
          {saved && <button type="button" className="pj-btn is-ghost is-sm" disabled={working} onClick={() => void removeKey()}>{busy === "remove" ? <Spinner size={13} /> : <Trash2 size={14} />}{local ? "Remove" : "Remove key"}</button>}
          <button type="button" className="pj-btn is-secondary is-sm" disabled={working || vaultBlocked || !canAsk} onClick={() => void runTest()}>{busy === "test" ? <Spinner size={13} /> : <Play size={13} />}Test connection</button>
          <button type="button" className="pj-btn is-primary is-sm" disabled={working || vaultBlocked || !status} onClick={() => void save()}>{busy === "save" ? <Spinner size={13} /> : <KeyRound size={14} />}{local ? "Use this" : "Save AI key"}</button>
        </div>
        <CalendarAccessPanel />
        <WebSearchPanel key={onDeviceActive ? "on-this-computer" : "with-account"} />
      </div>
    </Modal>
  );
}

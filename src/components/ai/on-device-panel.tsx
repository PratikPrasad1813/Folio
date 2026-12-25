"use client";

/**
 * "Folio AI on this computer": download, switch on, switch off and remove the two on-computer models.
 * Desktop app only. Everything runs through the desktop app's own commands (src/lib/desktop/ondevice.ts); the
 * download carries on in the app if this window is closed, and this panel picks it up again when it is opened.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Cpu, Download, ExternalLink, Power, Square, Trash2 } from "lucide-react";
import { Spinner } from "@/components/ui";
import { ProviderLogo } from "@/components/ai/provider-logo";
import { activeOnDeviceModel, chooseOnDeviceModel, onDeviceConfig } from "@/lib/desktop/ondevice-choice";
import {
  onDeviceCancel, onDeviceInstall, onDeviceProgress, onDeviceRemove, onDeviceStatus, onDeviceStop, readableSize,
  type OnDeviceModelStatus, type OnDeviceProgress, type OnDeviceStatus,
} from "@/lib/desktop/ondevice";
import { testConnection } from "@/lib/folio-ai/provider-check";
import type { OnDeviceProviderId } from "@/lib/folio-ai/provider-catalog";

const LITE: OnDeviceProviderId = "folio-ai-lite";
const FINISHED = new Set(["done", "error", "cancelled"]);

type Doing = { id: OnDeviceProviderId; what: "use" | "off" | "remove" } | null;
type Outcome = { id: OnDeviceProviderId; ok: boolean; text: string } | null;

function messageOf(error: unknown): string {
  const message = error instanceof Error && error.message ? error.message : "Folio AI on this computer ran into a problem. Please try again.";
  return message.length > 320 ? `${message.slice(0, 317)}…` : message;
}

/** "16 GB", "7.6 GB": memory and disk sizes in words a person knows. */
function gigabytes(value: number): string {
  return `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10} GB`;
}

function stageText(progress: OnDeviceProgress, label: string): string {
  const what = progress.item === "engine" ? `${label}’s engine` : label;
  if (progress.stage === "checking") return `Checking that ${what} downloaded safely and completely…`;
  if (progress.stage === "unpacking") return `Unpacking ${what}…`;
  return `Downloading ${what}…`;
}

export function OnDevicePanel({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const [info, setInfo] = useState<OnDeviceStatus | null>(null);
  const [active, setActive] = useState<OnDeviceProviderId | null>(null);
  const [loadError, setLoadError] = useState("");
  const [progress, setProgress] = useState<OnDeviceProgress | null>(null);
  /** The model whose download this panel is following. */
  const [watching, setWatching] = useState<OnDeviceProviderId | null>(null);
  const [doing, setDoing] = useState<Doing>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [warnLite, setWarnLite] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<OnDeviceProviderId | null>(null);
  const alive = useRef(true);
  const checkboxId = "folio-ai-lite-understood";

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const reload = useCallback(async (): Promise<OnDeviceStatus | null> => {
    try {
      const [next, chosen] = await Promise.all([onDeviceStatus(), activeOnDeviceModel()]);
      if (!alive.current) return null;
      setInfo(next);
      setActive(chosen);
      setLoadError("");
      return next;
    } catch (failure) {
      if (alive.current) setLoadError(messageOf(failure));
      return null;
    }
  }, []);

  // First look. A download that is already running (the window was closed and opened again) is picked up.
  useEffect(() => {
    void (async () => {
      const next = await reload();
      if (!next?.installing || !alive.current) return;
      try {
        const now = await onDeviceProgress();
        if (alive.current && now.modelId && !FINISHED.has(now.stage)) { setProgress(now); setWatching(now.modelId as OnDeviceProviderId); }
      } catch { /* the next look will try again */ }
    })();
  }, [reload]);

  // Follow a download until it ends.
  useEffect(() => {
    if (!watching) return undefined;
    let stopped = false;
    const look = async () => {
      try {
        const now = await onDeviceProgress();
        if (stopped || !alive.current) return;
        setProgress(now);
        if (FINISHED.has(now.stage)) {
          stopped = true;
          setWatching(null);
          const label = now.modelId === LITE ? "Folio AI Lite" : "Folio AI";
          if (now.stage === "done") setOutcome({ id: watching, ok: true, text: `${label} is downloaded. Press “Use this” to switch it on.` });
          else setOutcome({ id: watching, ok: false, text: now.message || `The ${label} download did not finish. Press Download to try again.` });
          void reload();
        }
      } catch { /* the next look will try again */ }
    };
    const timer = window.setInterval(() => void look(), 600);
    void look();
    return () => { stopped = true; window.clearInterval(timer); };
  }, [watching, reload]);

  async function startDownload(id: OnDeviceProviderId) {
    setOutcome(null); setConfirmRemove(null); setWarnLite(false); setUnderstood(false);
    try {
      await onDeviceInstall(id);
      setProgress({ stage: "downloading", modelId: id, item: "", doneBytes: 0, totalBytes: 0, message: null });
      setWatching(id);
      void reload();
    } catch (failure) {
      setOutcome({ id, ok: false, text: messageOf(failure) });
    }
  }

  async function stopDownload() {
    try { await onDeviceCancel(); } catch (failure) { if (watching) setOutcome({ id: watching, ok: false, text: messageOf(failure) }); }
  }

  async function switchOn(id: OnDeviceProviderId) {
    setOutcome(null); setConfirmRemove(null); setDoing({ id, what: "use" });
    try {
      // Starting loads the model into memory, which takes a little while the first time. Then one tiny question proves it answers.
      const config = await onDeviceConfig(id);
      const test = await testConnection(config);
      if (!test.ok) { if (alive.current) setOutcome({ id, ok: false, text: test.message }); return; }
      await chooseOnDeviceModel(id);
      if (!alive.current) return;
      onSaved();
      onClose();
    } catch (failure) {
      if (alive.current) setOutcome({ id, ok: false, text: messageOf(failure) });
    } finally {
      if (alive.current) { setDoing(null); void reload(); }
    }
  }

  async function switchOff(id: OnDeviceProviderId) {
    setOutcome(null); setDoing({ id, what: "off" });
    try {
      await chooseOnDeviceModel(null);
      try { await onDeviceStop(); } catch { /* it also stops by itself after a while */ }
      if (!alive.current) return;
      onSaved();
      await reload();
    } catch (failure) {
      if (alive.current) setOutcome({ id, ok: false, text: messageOf(failure) });
    } finally {
      if (alive.current) setDoing(null);
    }
  }

  async function removeFiles(id: OnDeviceProviderId) {
    setOutcome(null); setConfirmRemove(null); setDoing({ id, what: "remove" });
    try {
      if (active === id) { await chooseOnDeviceModel(null); onSaved(); }
      try { await onDeviceStop(); } catch { /* nothing was running */ }
      await onDeviceRemove(id);
      if (alive.current) setOutcome({ id, ok: true, text: "The files were removed from this computer." });
    } catch (failure) {
      if (alive.current) setOutcome({ id, ok: false, text: messageOf(failure) });
    } finally {
      if (alive.current) { setDoing(null); void reload(); }
    }
  }

  const heading = <h3>Folio AI on this computer</h3>;

  if (loadError) {
    return (
      <section className="fa-settings-section fa-ondevice">
        {heading}
        <p className="fa2-muted">Folio AI on this computer could not be checked right now. You can still use any AI provider below.</p>
        <p className="form-error" role="alert">{loadError}</p>
      </section>
    );
  }
  if (!info) {
    return <section className="fa-settings-section fa-ondevice">{heading}<p className="fa2-muted"><Spinner size={12} /> Looking at this computer…</p></section>;
  }
  if (!info.supported) {
    return (
      <section className="fa-settings-section fa-ondevice">
        {heading}
        <p className="fa2-muted">Folio AI cannot run on this kind of computer yet. It needs a 64-bit Windows, Mac or Linux computer. You can still use any AI provider below.</p>
      </section>
    );
  }
  const anyReady = info.models.some(model => model.ready || model.installed);
  if (!anyReady) {
    return (
      <section className="fa-settings-section fa-ondevice">
        {heading}
        <p className="fa2-muted">Folio AI will run on this computer, with no internet and no key. It is not part of this version of Folio yet. A newer version will have it. For now, pick an AI provider below.</p>
      </section>
    );
  }

  const downloading = Boolean(watching) || info.installing;
  const percent = progress && progress.totalBytes > 0 ? Math.min(100, Math.floor((progress.doneBytes / progress.totalBytes) * 100)) : null;

  const card = (model: OnDeviceModelStatus) => {
    const id = model.id;
    const lite = id === LITE;
    const inUse = active === id && model.installed;
    const following = watching === id;
    const here = doing?.id === id ? doing.what : null;
    const result = outcome?.id === id ? outcome : null;
    const anyBusy = doing !== null || downloading;
    return (
      <div key={id} className={`fa-ondevice-card ${inUse ? "is-on" : ""}`}>
        <div className="fa-ondevice-head">
          <ProviderLogo provider={id} size={26} />
          <div>
            <strong>{model.label}{inUse ? <span className="fa-ondevice-tag">In use</span> : null}</strong>
            <span>
              {lite
                ? "Smaller and quicker. Text only, and less capable."
                : model.vision ? "The full on-computer model. Reads text and pictures." : "The full on-computer model."}
            </span>
          </div>
        </div>

        {following ? (
          <div className="fa-ondevice-progress">
            <div className="fa-ondevice-bar" role="progressbar" aria-label={`${model.label} download`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
              <span style={{ width: `${percent ?? 4}%` }} />
            </div>
            <p>
              {progress ? stageText(progress, model.label) : "Starting…"}
              {percent !== null && progress?.stage === "downloading" ? ` ${percent}% of ${readableSize(progress.totalBytes)}` : ""}
            </p>
            <p className="fa-ondevice-hint">You can close this window. The download carries on, and if it stops it carries on from where it got to.</p>
            <button type="button" className="pj-btn is-secondary is-sm" onClick={() => void stopDownload()}><Square size={12} />Stop download</button>
          </div>
        ) : model.installed ? (
          <>
            <p className="fa-ondevice-hint">
              {model.label} is on this computer ({lite ? "about 0.8 GB" : "about 4 GB"} of disk space). Your messages are answered here, not by an AI company. If you are signed in to a Folio account, your chats are still saved to it as usual.
            </p>
            <div className="fa-ondevice-buttons">
              {inUse ? (
                <button type="button" className="pj-btn is-secondary is-sm" disabled={anyBusy} onClick={() => void switchOff(id)}>{here === "off" ? <Spinner size={13} /> : <Power size={13} />}Switch off</button>
              ) : (
                <button type="button" className="pj-btn is-primary is-sm" disabled={anyBusy} onClick={() => void switchOn(id)}>{here === "use" ? <Spinner size={13} /> : <Cpu size={13} />}{here === "use" ? "Starting…" : "Use this"}</button>
              )}
              {confirmRemove === id ? (
                <span className="fa-ondevice-confirm">
                  Remove {model.label} from this computer?
                  <button type="button" className="pj-btn is-secondary is-sm" disabled={anyBusy} onClick={() => void removeFiles(id)}>Yes, remove</button>
                  <button type="button" className="pj-btn is-ghost is-sm" onClick={() => setConfirmRemove(null)}>Keep it</button>
                </span>
              ) : (
                <button type="button" className="pj-btn is-ghost is-sm" disabled={anyBusy} onClick={() => setConfirmRemove(id)}>{here === "remove" ? <Spinner size={13} /> : <Trash2 size={13} />}Remove files</button>
              )}
            </div>
            {here === "use" && <p className="fa-ondevice-hint">The first start loads the model into memory. It can take a minute on a slower computer.</p>}
          </>
        ) : (
          <>
            {active === id && <p className="fa-ondevice-hint">This was switched on, but its files are no longer on this computer. Download it again to use it.</p>}
            {!model.ready ? (
              <p className="fa-ondevice-hint">Not available in this version of Folio yet. A newer version will have it.</p>
            ) : (
              <>
                <p className="fa-ondevice-hint">
                  Download size about {readableSize(model.downloadBytes)}{info.device.freeDiskGb !== null ? ` · ${gigabytes(info.device.freeDiskGb)} free on this computer` : ""}. It downloads once, and you need internet only for that.
                </p>
                {model.tooSmall && <p className="fa-test-result is-bad" role="note"><AlertTriangle size={15} /><span>{model.tooSmall}</span></p>}
                {lite && warnLite ? (
                  <div className="fa-ondevice-warn" role="group" aria-label="About Folio AI Lite">
                    <p><strong>Before you download Folio AI Lite</strong></p>
                    <p>
                      Folio AI Lite is much smaller than Folio AI, and less capable than Folio AI and than every other AI you can connect to Folio, cloud or local.
                      It will make more mistakes, can lose track in long chats, cannot read pictures, and may need you to ask again for bigger jobs like planning a whole week.
                      Folio still checks every change it makes to your workspace and asks you first. Choose it only if your computer is too small for Folio AI.
                    </p>
                    <label htmlFor={checkboxId} className="fa-ondevice-check">
                      <input id={checkboxId} type="checkbox" checked={understood} onChange={event => setUnderstood(event.target.checked)} />
                      <span>I understand Folio AI Lite is less capable than Folio AI and than other AI providers.</span>
                    </label>
                    <div className="fa-ondevice-buttons">
                      <button type="button" className="pj-btn is-primary is-sm" disabled={!understood || anyBusy} onClick={() => void startDownload(id)}><Download size={13} />Download Lite anyway</button>
                      <button type="button" className="pj-btn is-secondary is-sm" disabled={anyBusy} onClick={() => { setWarnLite(false); setUnderstood(false); }}>Get Folio AI instead</button>
                      <button type="button" className="pj-btn is-ghost is-sm" onClick={() => { setWarnLite(false); setUnderstood(false); }}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="fa-ondevice-buttons">
                    <button type="button" className="pj-btn is-primary is-sm" disabled={anyBusy} onClick={() => { if (lite) { setWarnLite(true); setUnderstood(false); } else void startDownload(id); }}><Download size={13} />Download</button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {result && (result.ok
          ? <p className="fa-test-result is-ok" role="status"><CheckCircle2 size={15} /><span>{result.text}</span></p>
          : <p className="fa-test-result is-bad" role="alert"><AlertTriangle size={15} /><span>{result.text}</span></p>)}
      </div>
    );
  };

  return (
    <section className="fa-settings-section fa-ondevice">
      {heading}
      <p className="fa2-muted">
        An AI that runs on this computer. No key, no account, and it works without internet. This computer has {gigabytes(info.device.ramGb)} of memory and {info.device.cpuCores} processor cores
        {info.device.freeDiskGb !== null ? `, with ${gigabytes(info.device.freeDiskGb)} of free disk space` : ""}.
      </p>
      <div className="fa-ondevice-grid">{info.models.map(card)}</div>
      <p className="fa-ondevice-fine">
        Folio AI is built on Google’s Gemma 4 E2B (Apache 2.0 licence) and Folio AI Lite on Google’s Gemma 3 1B (Gemma Terms of Use). Folio customises them with its own instructions; it does not retrain them.
        Gemma 3’s own{" "}
        <a href="https://ai.google.dev/gemma/terms" target="_blank" rel="noreferrer">terms <ExternalLink size={10} aria-hidden="true" /></a>{" "}
        apply to Folio AI Lite. Folio is not made or endorsed by Google.
        Before you uninstall Folio, press “Remove files” above, or tick “Delete the application data” in the uninstaller, so these large files do not stay on your disk.
      </p>
    </section>
  );
}

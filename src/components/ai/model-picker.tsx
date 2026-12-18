"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, KeyRound, RotateCcw, Search } from "lucide-react";
import { Spinner } from "@/components/ui";
import { ModelBadges } from "@/components/ai/model-badges";
import { ProviderLogo } from "@/components/ai/provider-logo";
import { listAIModels, type AIKeyStatus } from "@/lib/folio-ai/byok-provider";
import type { ModelInfo } from "@/lib/folio-ai/model-info";
import { BYOK_PROVIDERS, type BYOKProviderId } from "@/lib/folio-ai/provider-catalog";

const SHOWN_AT_ONCE = 60;

/** The model switcher under the message box: the provider's live list, searchable. */
export function ModelPicker({ status, label, disabled, onPick, onOpenSettings }: {
  status: AIKeyStatus | null;
  label: string;
  disabled: boolean;
  onPick: (provider: BYOKProviderId, model: string) => void;
  onOpenSettings: () => void;
}) {
  const active = status?.active ?? null;
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<BYOKProviderId | null>(null);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const asked = useRef<BYOKProviderId | null>(null);
  const panelId = useId();

  function load(target: BYOKProviderId, fresh = false) {
    asked.current = target;
    setProvider(target);
    setModels(null);
    setError("");
    listAIModels({ provider: target, fresh })
      .then(list => { if (asked.current === target) setModels(list); })
      .catch(failure => { if (asked.current === target) setError(failure instanceof Error ? failure.message : "The list could not be loaded."); });
  }

  function close(refocus = true) {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }

  function toggle() {
    if (open) { close(); return; }
    if (!active) { onOpenSettings(); return; }
    setQuery("");
    setOpen(true);
    load(active.provider);
  }

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  const wanted = query.trim().toLowerCase();
  const found = (models ?? []).filter(model => !wanted || `${model.id} ${model.label}`.toLowerCase().includes(wanted));
  const others = status?.keys ?? [];

  return (
    <div className="fa2-picker" ref={rootRef}>
      <button ref={triggerRef} type="button" className="fa2-pill fa-model-pill" onClick={toggle} disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined} title="Change model">
        {active ? <ProviderLogo provider={active.provider} size={16} /> : <KeyRound size={13} aria-hidden="true" />}
        <span className="fa-model-pill-label">{active ? label : "Set up your AI"}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && provider && (
        <div className="fa2-picker-panel" id={panelId} role="dialog" aria-label="Choose a model">
          {others.length > 1 && (
            <div className="fa2-picker-providers" role="group" aria-label="Your providers">
              {others.map(key => (
                <button type="button" key={key.provider} className={key.provider === provider ? "is-on" : ""} aria-pressed={key.provider === provider} onClick={() => { setQuery(""); load(key.provider); }}>
                  <ProviderLogo provider={key.provider} size={16} />{BYOK_PROVIDERS[key.provider].shortLabel}
                </button>
              ))}
            </div>
          )}
          <div className="fa2-picker-search">
            <Search size={14} aria-hidden="true" />
            <input type="search" value={query} autoFocus aria-label="Search models" placeholder={`Search ${BYOK_PROVIDERS[provider].shortLabel} models`} onChange={event => setQuery(event.target.value)} />
            <button type="button" aria-label="Refresh the list" title="Refresh the list" onClick={() => load(provider, true)}><RotateCcw size={13} /></button>
          </div>
          <div className="fa2-picker-list">
            {error && <p className="form-error" role="alert">{error}</p>}
            {!error && !models && <p className="fa2-picker-note" role="status"><Spinner size={13} />Asking {BYOK_PROVIDERS[provider].shortLabel} for its models…</p>}
            {!error && models && !found.length && <p className="fa2-picker-note">{models.length ? "No model matches that." : "No chat models found."}</p>}
            {found.slice(0, SHOWN_AT_ONCE).map(model => {
              const current = active?.provider === provider && active.model === model.id;
              return (
                <button type="button" key={model.id} className={`fa2-picker-model ${current ? "is-on" : ""}`} aria-current={current ? "true" : undefined} onClick={() => { close(); if (!current) onPick(provider, model.id); }}>
                  <span className="fa2-picker-name">
                    <strong>{model.label}</strong>
                    <small>{model.label === model.id ? (model.released ?? "") : model.id}{model.retiring ? " · being retired" : ""}</small>
                  </span>
                  <ModelBadges model={model} />
                  {current && <Check size={14} aria-hidden="true" />}
                </button>
              );
            })}
            {found.length > SHOWN_AT_ONCE && <p className="fa2-picker-note">{found.length - SHOWN_AT_ONCE} more — type to search.</p>}
          </div>
          <button type="button" className="fa2-picker-settings" onClick={() => { close(false); onOpenSettings(); }}><KeyRound size={13} aria-hidden="true" />Providers and keys…</button>
        </div>
      )}
    </div>
  );
}

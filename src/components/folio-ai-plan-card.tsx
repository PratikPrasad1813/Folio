"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Check, RotateCcw, Undo2, Wand2 } from "lucide-react";
import { Spinner } from "@/components/ui";
import { ACTION_BY_ID } from "@/lib/folio-ai/actions";
import { eventWhen } from "@/lib/folio-ai/calendar-access";
import { describePlan, eventsToUndo, summarisePlan, wasRemoved, type PlanActionLike, type PreviewStep } from "@/lib/folio-ai/plan-preview";
import type { AIActionResult } from "@/lib/folio-ai/types";

const COLLAPSED_LINES = 8;
const MAX_NAMED_EVENTS = 10;

const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Titles of the calendar events a plan wants to change or delete, so the person can see which ones they are. */
function useEventNames(actions: PlanActionLike[], waiting: boolean): ReadonlyMap<string, string> {
  const [eventNames, setEventNames] = useState<ReadonlyMap<string, string>>(new Map());
  const wanted = actions
    .filter(action => action.id === "update_calendar_event" || action.id === "delete_calendar_event")
    .map(action => String(action.params.eventId ?? ""))
    .filter(Boolean)
    .slice(0, MAX_NAMED_EVENTS)
    .join("\n");

  useEffect(() => {
    if (!wanted || !waiting) return;
    let cancelled = false;
    const read = async (id: string): Promise<[string, string] | null> => {
      try {
        const response = await fetch(`/api/integrations/google/events/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!response.ok) return null;
        const { event } = await response.json();
        const when = eventWhen(event.allDay ? event.startDate : event.startAt, event.allDay ? event.endDate : event.endAt, event.allDay, deviceTimezone());
        return [id, `${event.title}${when ? ` (${when})` : ""}`];
      } catch {
        return null; // the plan still shows, only without the title
      }
    };
    void Promise.all(wanted.split("\n").map(read)).then(found => {
      if (!cancelled) setEventNames(new Map(found.filter((entry): entry is [string, string] => entry !== null)));
    });
    return () => { cancelled = true; };
  }, [wanted, waiting]);

  return eventNames;
}

function PlanStep({ step }: { step: PreviewStep }) {
  const [expanded, setExpanded] = useState(false);
  const lines = step.lines.filter(line => line.text || line.chips.length);
  if (!lines.length && step.kind !== "other") return null;
  const shown = expanded ? lines : lines.slice(0, COLLAPSED_LINES);
  return (
    <section className={`fa-plan-step is-${step.kind}${step.nested ? " is-nested" : ""}${step.destructive ? " is-destructive" : ""}`}>
      <h4>{step.heading}</h4>
      {shown.length > 0 && (
        <ul>
          {shown.map((line, index) => (
            <li key={`${line.text}-${index}`}>
              <span className="fa-plan-text">{line.text || "—"}</span>
              {line.chips.length > 0 && (
                <span className="fa-plan-chips">
                  {line.chips.map(chip => <span className="fa-param-chip" key={chip}>{chip}</span>)}
                </span>
              )}
              {line.note && <small>{line.note}</small>}
            </li>
          ))}
        </ul>
      )}
      {lines.length > COLLAPSED_LINES && (
        <button type="button" className="fa-plan-more" onClick={() => setExpanded(value => !value)}>
          {expanded ? "Show fewer" : `Show ${lines.length - COLLAPSED_LINES} more`}
        </button>
      )}
    </section>
  );
}

export interface ActionPreviewCardProps {
  messageId: string;
  actions: PlanActionLike[];
  status: "pending" | "running" | "done" | "error";
  results?: AIActionResult[];
  /** Names of items that already exist (id → name), so a change reads as "Finish chapter 3" and not as an id. */
  names?: ReadonlyMap<string, string>;
  onExecute: (messageId: string, actions: PlanActionLike[]) => void;
  /** Takes back the calendar events this plan added. */
  onUndo: (messageId: string) => void;
  undoing?: boolean;
  undoError?: string;
}

export function ActionPreviewCard({ messageId, actions, status, results, names, onExecute, onUndo, undoing, undoError }: ActionPreviewCardProps) {
  const [confirmed, setConfirmed] = useState(false);
  const needsConfirmation = actions.some(entry => ACTION_BY_ID[entry.id]?.confirmation !== "none");
  const running = status === "running";
  const hasFailedResults = results?.some(result => !result.ok);
  const isPartial = status === "done" && hasFailedResults;
  const isDoneAll = status === "done" && !hasFailedResults;
  const eventNames = useEventNames(actions, status === "pending");
  const steps = describePlan(actions, eventNames.size ? new Map([...(names ?? []), ...eventNames]) : names, deviceTimezone());
  const added = status === "done" ? eventsToUndo(results).length : 0;

  const statusBadge =
    status === "pending"
      ? { label: "Ready for review", className: "is-waiting" }
      : running
        ? { label: "Running…", className: "is-running" }
        : isPartial
          ? { label: "Partially completed", className: "is-waiting" }
          : isDoneAll
            ? { label: "Completed", className: "is-completed" }
            : { label: "Failed", className: "is-failed" };

  return (
    <div className={`fa-action-preview ${needsConfirmation ? "is-sensitive" : ""} ${running ? "is-running" : ""}`}>
      <div className="fa-action-head">
        <span><Wand2 size={14} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong>{status === "done" ? "What was set up" : "Plan for your review"}</strong>
          <small>{summarisePlan(actions)}{status === "pending" ? " · nothing changes until you approve" : ""}</small>
        </div>
        <span className={`fa-task-badge ${statusBadge.className}`}>{statusBadge.label}</span>
      </div>
      <div className="fa-plan">
        {steps.map(step => <PlanStep key={step.key} step={step} />)}
      </div>
      {needsConfirmation && status === "pending" && (
        <label className="fa-confirm-row">
          <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          <span>This plan deletes or removes something. I understand and want to run it.</span>
        </label>
      )}
      {status === "pending" && (
        <div className="fa-action-actions">
          <button
            type="button"
            className="pj-btn is-primary is-sm"
            disabled={(needsConfirmation && !confirmed) || running}
            onClick={() => onExecute(messageId, actions)}
          >
            {running ? <Spinner size={13} /> : <Check size={13} />}
            {running ? "Setting up…" : "Approve & run"}
          </button>
        </div>
      )}
      {status === "running" && (
        <p className="fa-action-status" role="status">
          <Spinner size={13} />
          Setting this up in your workspace…
        </p>
      )}
      {status === "done" && results && (
        <div className="fa-action-results">
          {results.map((result, index) => (
            <p key={`${result.actionId}-${index}`} className={wasRemoved(result) ? "is-removed" : result.ok ? "is-ok" : "is-error"}>
              <span>{wasRemoved(result) ? <Undo2 size={12} /> : result.ok ? <Check size={12} /> : <AlertTriangle size={12} />}</span>
              {wasRemoved(result) ? <><s>{result.summary}</s> Removed again.</> : result.ok ? result.summary : `${result.summary}${result.error && !result.summary.includes(result.error) ? ` ${result.error}` : ""}`}
            </p>
          ))}
        </div>
      )}
      {added > 0 && (
        <div className="fa-action-undo">
          <button type="button" className="pj-btn is-secondary is-sm" disabled={undoing} onClick={() => onUndo(messageId)}>
            {undoing ? <Spinner size={12} /> : <Undo2 size={12} />}
            {undoing ? "Removing…" : "Undo calendar events"}
          </button>
          <small>Takes {added === 1 ? "the event" : `the ${added} events`} this plan added back out of Google Calendar. Everything else stays.</small>
        </div>
      )}
      {undoError && <p className="fa-action-status is-error fa-undo-error" role="alert"><AlertTriangle size={13} />{undoError}</p>}
      {status === "error" && (
        <div style={{ padding: "0 12px 10px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <p className="fa-action-status is-error" role="alert" style={{ margin: 0 }}>
            <AlertTriangle size={13} />
            Folio couldn’t finish running this plan. Look through your workspace first, in case some steps went through, then try again.
          </p>
          <button type="button" className="pj-btn is-secondary is-sm" onClick={() => onExecute(messageId, actions)}>
            <RotateCcw size={12} />
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

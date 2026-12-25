/**
 * Writes one Folio AI reply: talks to the AI provider, passes the words on as they arrive, and, when the
 * reply holds a plan or a question that cannot be used, asks the model (up to twice) to fix just what is wrong.
 * A plan is mended step by step: the steps that were fine are kept, only the broken ones are sent back, and
 * if some still cannot be fixed the person gets the steps that work, with a plain note about the rest.
 *
 * Folio's server runs this for the website and for signed-in apps. The desktop app runs the very same
 * code on this computer for a local user, so the reply behaves identically either way. It never touches
 * a database: the caller says where the words go (`send`) and when to stop (`controller`).
 */
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { streamBYOKChat, type BYOKConfig, type StreamChatMessage } from "@/lib/folio-ai/byok-service";
import {
  analyseReply,
  blockFromRepair,
  idsInText,
  mergeRepairedSteps,
  planBlockFrom,
  repairRequest,
  repairStepsRequest,
  spliceRepair,
  stripProtocolBlocks,
} from "@/lib/folio-ai/intent-pipeline";
import type { ThinkingRequest } from "@/lib/folio-ai/model-info";
import { firstWordTimeout } from "@/lib/folio-ai/thinking";
import {
  MAX_SEARCHES_PER_REPLY,
  readSearchRequest,
  searchResultsMessage,
  stripSearchBlocks,
  type SearchOutcome,
} from "@/lib/folio-ai/web-search";

export const PROVIDER_TIMEOUT_MESSAGE = "Your AI provider is taking too long to answer. Try again, or pick a faster model in AI Settings.";
export const PROVIDER_EMPTY_MESSAGE = "Your AI provider finished without writing a reply. Try again, or pick another model in AI Settings.";
export const REPAIR_FAILED_NOTE = "I tried to set this up, but what I wrote was not in a form Folio can run, even after I tried to fix it. Nothing has been changed. Please send your request again, or ask for a smaller first step.";
/** How many times the model is asked to fix its plan. Most plans are fixed by the first. */
const MAX_REPAIR_ROUNDS = 2;
/** The whole reply, fixes included, has to finish inside this (Folio's server stops a request at five minutes). */
const OVERALL_LIMIT_MS = 270_000;
/** A fix is not started with less time than this left. */
const MIN_FIX_TIME_MS = 20_000;

const stepsWord = (count: number) => `${count} ${count === 1 ? "step" : "steps"}`;

/** What the person is told when only part of a plan could be used. Plain words, nothing about JSON. */
export function partialPlanNote(ready: number, failed: number, moreToCome: boolean): string {
  if (failed > 0 && moreToCome) {
    return `This plan came out only in part. ${stepsWord(ready)} ${ready === 1 ? "is" : "are"} ready for you to review. ${stepsWord(failed)} could not be written in a form Folio can run, and the rest did not fit in one reply. Approve these first, then ask me to do the rest.`;
  }
  if (failed > 0) {
    return `I could not write ${stepsWord(failed)} of this plan in a form Folio can run, so I left ${failed === 1 ? "it" : "them"} out. The other ${stepsWord(ready)} ${ready === 1 ? "is" : "are"} ready for you to review. After you approve ${ready === 1 ? "it" : "them"}, ask me to redo the missing ${failed === 1 ? "step" : "steps"}.`;
  }
  return `The plan was longer than I could write in one go, so this covers the first ${stepsWord(ready)}. Approve ${ready === 1 ? "it" : "these"}, then ask me to continue with the rest.`;
}

export interface ReplyRun {
  config: BYOKConfig;
  /** Talks to the AI provider. Only tests pass this; everything else uses the real one. */
  stream?: typeof streamBYOKChat;
  messages: StreamChatMessage[];
  thinking?: ThinkingRequest;
  /** True when the app is asking the AI to carry on a reply that was cut off: the plan can only be checked once it is whole. */
  resuming: boolean;
  /** Aborted to stop the reply (the person pressed Stop, or something went wrong). */
  controller: AbortController;
  /** How long to wait for the provider's first word. */
  firstTokenTimeoutMs: number;
  /** Room for the reply. Left out, the usual size for a cloud provider; a model on this computer is given less. */
  maxOutputTokens?: number;
  /** Time for the whole reply, fixes included. Left out, the limit of Folio's server. */
  overallLimitMs?: number;
  /**
   * Runs a web search the model asked for and says what came of it. Left out, the model is not offered search
   * (the instructions only mention it when a search key is saved).
   */
  search?: (query: string, signal: AbortSignal) => Promise<SearchOutcome>;
  /** Only used in log lines. */
  taskId: string;
  send: (payload: Record<string, unknown>) => void;
}

export const SEARCH_UNANSWERED_NOTE = "I looked this up on the web but could not finish writing the answer. Please ask me again.";
export const SEARCH_USED_UP_NOTE = "I wanted to look more things up, but I can only search a couple of times for each message. Ask me again and tell me which part to look into.";

/**
 * Runs the reply to the end. It never throws: a failure is sent as `{ type: "error" }` so the person sees it,
 * and the caller then closes the stream.
 */
export async function runReply(run: ReplyRun): Promise<void> {
  const { config, messages, thinking, resuming, controller, send, taskId } = run;
  const stream = run.stream ?? streamBYOKChat;
  // The second try (fixing an unusable plan) has its own limit so a slow fix never takes the whole reply down with it.
  const repairTimeoutMs = Math.max(run.firstTokenTimeoutMs * 2, 60_000);
  const startedAt = Date.now();
  const outputRoom = run.maxOutputTokens ?? FOLIO_AI_CONFIG.maxOutputTokens;
  const overallLimit = run.overallLimitMs ?? OVERALL_LIMIT_MS;
  let firstWordAt = 0;
  let timedOut = false;
  let reply = "";
  let thinkingShown = false;
  const firstWordTimer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(PROVIDER_TIMEOUT_MESSAGE));
  }, firstWordTimeout(run.firstTokenTimeoutMs, thinking));
  console.info(`[folio-ai] reply started provider=${config.provider} model=${config.model} task=${taskId}`);

  /**
   * Asks the model one follow-up question about its own reply, with its own time limit. Returns what it wrote,
   * or null when it could not answer (the person pressing Stop ends the whole reply instead).
   */
  const askAgain = async (written: string, request: string, limitMs: number, onPiece?: (piece: string) => void): Promise<string | null> => {
    const second = new AbortController();
    const stop = () => second.abort(controller.signal.reason);
    controller.signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(() => second.abort(new Error("The second try took too long.")), limitMs);
    try {
      let fixed = "";
      await stream(config, {
        messages: [...messages, { role: "assistant", content: written }, { role: "user", content: request }],
        signal: second.signal,
        maxOutputTokens: outputRoom,
        onToken: token => { fixed += token; onPiece?.(token); },
      });
      return fixed;
    } catch (error) {
      // The person pressing Stop ends the whole reply; any other problem with the second try only means "could not fix it".
      if (controller.signal.aborted) throw error;
      console.warn(`[folio-ai] the second try failed task=${taskId}:`, error instanceof Error ? error.message : error);
      return null;
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", stop);
    }
  };

  /**
   * A plan or a question block that is in the reply but cannot be used (cut off, bad JSON, a bad date, a made-up id)
   * is sent back to the model, asking for only what is wrong. A plan is mended step by step: the steps that were
   * fine are kept and only the others are asked for again. If some cannot be fixed, the person still gets the steps
   * that work, with a note. Returns the whole corrected reply, or null when the reply was fine.
   */
  const repairIfNeeded = async (): Promise<string | null> => {
    if (resuming) return null;
    // Every id the model was shown. An id that is not among them is made up, whatever it looks like.
    const known = idsInText(messages.map(message => message.content));
    const knownIds = known.size ? known : undefined;
    let current = reply;
    let analysis = analyseReply(current, { knownIds });
    if (!analysis.problem) return null;
    let moreToCome = analysis.reading?.cutOff ?? false;
    console.info(`[folio-ai] reply had an unusable block (${analysis.problem}); asking the model to fix it task=${taskId}`);
    for (let round = 1; round <= MAX_REPAIR_ROUNDS; round++) {
      const reading = analysis.reading;
      const timeLeft = overallLimit - (Date.now() - startedAt);
      if (timeLeft < MIN_FIX_TIME_MS) {
        console.warn(`[folio-ai] no time left for another fix task=${taskId}`);
        break;
      }
      send({ type: "stage", text: round === 1 ? "Checking the plan and fixing a detail…" : "Fixing the last details…" });
      const fixed = await askAgain(current, reading ? repairStepsRequest(reading, moreToCome) : repairRequest(analysis.problem ?? "The reply could not be used."), Math.min(repairTimeoutMs, timeLeft));
      if (fixed === null) break;
      if (reading) {
        const merged = mergeRepairedSteps(reading, fixed);
        if (!merged) {
          console.warn(`[folio-ai] the fix held no steps task=${taskId} round=${round}`);
          continue;
        }
        current = spliceRepair(current, planBlockFrom(merged.items));
        // A plan that stopped early is finished once the model has sent the rest, whole.
        moreToCome = moreToCome && merged.cutOff;
      } else {
        const block = blockFromRepair(fixed);
        if (!block) {
          console.warn(`[folio-ai] the fix held no block task=${taskId} round=${round}`);
          continue;
        }
        current = spliceRepair(current, block);
        moreToCome = false;
      }
      analysis = analyseReply(current, { knownIds });
      if (analysis.reading) moreToCome ||= analysis.reading.cutOff;
      if (!analysis.problem) {
        console.info(`[folio-ai] the unusable block was fixed task=${taskId} round=${round}`);
        // Everything that was written is usable. If the plan still stopped early, say so.
        const steps = analysis.plan?.length ?? 0;
        return moreToCome && steps ? `${current}\n\n${partialPlanNote(steps, 0, true)}` : current;
      }
      console.warn(`[folio-ai] the fix was still not usable (${analysis.problem}) task=${taskId} round=${round}`);
    }
    // Whatever steps do work are kept, so one stubborn step never costs the whole plan.
    const lead = stripProtocolBlocks(reply);
    const usable = analysis.reading?.steps.filter(step => step.action) ?? [];
    if (!usable.length) return `${lead}${lead ? "\n\n" : ""}${REPAIR_FAILED_NOTE}`;
    const failed = (analysis.reading?.steps.length ?? 0) - usable.length;
    console.info(`[folio-ai] keeping ${usable.length} usable steps and leaving out ${failed} task=${taskId}`);
    return `${lead}${lead ? "\n\n" : ""}${partialPlanNote(usable.length, failed, moreToCome)}\n\n${planBlockFrom(usable.map(step => step.raw))}`;
  };

  /**
   * When the model asked for a web search, runs it and lets the model write its answer from the results (up to
   * MAX_SEARCHES_PER_REPLY times). The answer streams in after whatever the model said before it searched.
   * Returns the whole finished reply, or null when the model did not ask to search.
   */
  const searchIfAsked = async (): Promise<string | null> => {
    const search = run.search;
    if (!search || resuming) return null;
    let current = reply;
    let searches = 0;
    while (searches < MAX_SEARCHES_PER_REPLY) {
      const query = readSearchRequest(current);
      if (!query) break;
      const timeLeft = overallLimit - (Date.now() - startedAt);
      if (timeLeft < MIN_FIX_TIME_MS) break;
      searches += 1;
      send({ type: "stage", text: `Searching the web for “${query.length > 60 ? `${query.slice(0, 59)}…` : query}”…` });
      const outcome = await search(query, controller.signal);
      if (!outcome.ok) send({ type: "notice", message: outcome.message });
      console.info(`[folio-ai] web search ${outcome.ok ? `found ${outcome.results} results` : "did not work"} task=${taskId}`);
      const lead = stripSearchBlocks(current).trim();
      if (lead) send({ type: "token", text: "\n\n" });
      let answer = "";
      const written = await askAgain(current, searchResultsMessage(query, outcome, MAX_SEARCHES_PER_REPLY - searches), Math.min(repairTimeoutMs, Math.max(MIN_FIX_TIME_MS, timeLeft)), piece => {
        answer += piece;
        send({ type: "token", text: piece });
      });
      if (written === null || !written.trim()) return `${lead}${lead ? "\n\n" : ""}${SEARCH_UNANSWERED_NOTE}`;
      current = `${lead}${lead ? "\n\n" : ""}${answer.trim()}`;
    }
    // Nothing was asked for, so the reply stays exactly as it was written.
    if (searches === 0 && !current.includes("[AI_SEARCH]")) return null;
    // A search block that is still there means the model wanted more than it was allowed.
    if (readSearchRequest(current) !== null || current.includes("[AI_SEARCH]")) {
      const clean = stripSearchBlocks(current).trim();
      return clean ? clean : SEARCH_USED_UP_NOTE;
    }
    return current;
  };

  try {
    await stream(config, {
      messages,
      signal: controller.signal,
      maxOutputTokens: outputRoom,
      thinking,
      onThinking: () => {
        // The model is at work, so the wait for its first word is over.
        clearTimeout(firstWordTimer);
        if (!thinkingShown && !reply) {
          thinkingShown = true;
          send({ type: "stage", text: "Thinking…" });
        }
      },
      onNotice: message => send({ type: "notice", message }),
      onToken: token => {
        if (!reply) {
          firstWordAt = Date.now();
          clearTimeout(firstWordTimer);
        }
        reply += token;
        send({ type: "token", text: token });
      },
      // Token counts from the provider are only passed on so the chat can show how long a reply is.
      onUsage: usage => {
        send({ type: "usage", promptTokens: usage.promptTokens, outputTokens: usage.outputTokens });
      },
    });
    if (!reply.trim()) throw new Error(PROVIDER_EMPTY_MESSAGE);
    console.info(`[folio-ai] reply finished provider=${config.provider} task=${taskId} firstWordMs=${firstWordAt - startedAt} totalMs=${Date.now() - startedAt}`);
    const searched = await searchIfAsked();
    if (searched !== null) reply = searched;
    const corrected = await repairIfNeeded();
    // What the person has been shown is changed to the finished reply (without the search blocks) when it differs.
    if (corrected !== null) send({ type: "replace", text: corrected });
    else if (searched !== null) send({ type: "replace", text: reply });
  } catch (error) {
    controller.abort(error);
    const message = timedOut
      ? PROVIDER_TIMEOUT_MESSAGE
      : error instanceof Error ? error.message.slice(0, 400) : "Your AI provider stream ended unexpectedly.";
    try {
      send({ type: "error", message });
    } catch {
      // stream already closed
    }
    console.error(`[folio-ai] reply failed provider=${config.provider} model=${config.model} task=${taskId} afterMs=${Date.now() - startedAt}${timedOut ? " (no first word)" : ""}:`, error instanceof Error ? error.message : error);
  } finally {
    clearTimeout(firstWordTimer);
  }
}

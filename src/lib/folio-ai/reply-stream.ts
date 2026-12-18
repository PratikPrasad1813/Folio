/**
 * Writes one Folio AI reply: talks to the AI provider, passes the words on as they arrive, and, when the
 * reply holds a plan or a question that cannot be used, asks the model once to fix just that block.
 *
 * Folio's server runs this for the website and for signed-in apps. The desktop app runs the very same
 * code on this computer for a local user, so the reply behaves identically either way. It never touches
 * a database: the caller says where the words go (`send`) and when to stop (`controller`).
 */
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { streamBYOKChat, type BYOKConfig, type StreamChatMessage } from "@/lib/folio-ai/byok-service";
import { analyseReply, blockFromRepair, repairRequest, spliceRepair, stripProtocolBlocks } from "@/lib/folio-ai/intent-pipeline";
import type { ThinkingRequest } from "@/lib/folio-ai/model-info";
import { firstWordTimeout } from "@/lib/folio-ai/thinking";

export const PROVIDER_TIMEOUT_MESSAGE = "Your AI provider is taking too long to answer. Try again, or pick a faster model in AI Settings.";
export const PROVIDER_EMPTY_MESSAGE = "Your AI provider finished without writing a reply. Try again, or pick another model in AI Settings.";
const REPAIR_FAILED_NOTE = "I wrote a plan for this, but part of it was not in a form Folio can run, and my second try did not fix it. Nothing has been changed. Please send your request again, or ask for a smaller first step.";

export interface ReplyRun {
  config: BYOKConfig;
  messages: StreamChatMessage[];
  thinking?: ThinkingRequest;
  /** True when the app is asking the AI to carry on a reply that was cut off: the plan can only be checked once it is whole. */
  resuming: boolean;
  /** Aborted to stop the reply (the person pressed Stop, or something went wrong). */
  controller: AbortController;
  /** How long to wait for the provider's first word. */
  firstTokenTimeoutMs: number;
  /** Only used in log lines. */
  taskId: string;
  send: (payload: Record<string, unknown>) => void;
}

/**
 * Runs the reply to the end. It never throws: a failure is sent as `{ type: "error" }` so the person sees it,
 * and the caller then closes the stream.
 */
export async function runReply(run: ReplyRun): Promise<void> {
  const { config, messages, thinking, resuming, controller, send, taskId } = run;
  // The second try (fixing an unusable plan) has its own limit so a slow fix never takes the whole reply down with it.
  const repairTimeoutMs = Math.max(run.firstTokenTimeoutMs * 2, 60_000);
  const startedAt = Date.now();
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
   * A plan or a question block that is in the reply but cannot be used (cut off, bad JSON, a made-up id)
   * is sent back to the model once, asking for only that block again. Returns the whole corrected reply,
   * or null when the reply was fine.
   */
  const repairIfNeeded = async (): Promise<string | null> => {
    if (resuming) return null;
    const analysis = analyseReply(reply);
    if (!analysis.problem) return null;
    console.info(`[folio-ai] reply had an unusable block (${analysis.problem}); asking the model to fix it task=${taskId}`);
    send({ type: "stage", text: "Checking the plan and fixing a detail…" });
    const second = new AbortController();
    const stop = () => second.abort(controller.signal.reason);
    controller.signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(() => second.abort(new Error("The second try took too long.")), repairTimeoutMs);
    try {
      let fixed = "";
      await streamBYOKChat(config, {
        messages: [...messages, { role: "assistant", content: reply }, { role: "user", content: repairRequest(analysis.problem) }],
        signal: second.signal,
        maxOutputTokens: FOLIO_AI_CONFIG.maxOutputTokens,
        onToken: token => { fixed += token; },
      });
      const block = blockFromRepair(fixed);
      if (block) {
        const next = spliceRepair(reply, block);
        const again = analyseReply(next);
        if (!again.problem && (again.plan || again.questions)) {
          console.info(`[folio-ai] the unusable block was fixed task=${taskId}`);
          return next;
        }
        console.warn(`[folio-ai] the second try was still not usable (${again.problem ?? "no block"}) task=${taskId}`);
      } else {
        console.warn(`[folio-ai] the second try held no block task=${taskId}`);
      }
    } catch (error) {
      // The person pressing Stop ends the whole reply; any other problem with the second try only means "could not fix it".
      if (controller.signal.aborted) throw error;
      console.warn(`[folio-ai] the second try failed task=${taskId}:`, error instanceof Error ? error.message : error);
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", stop);
    }
    const lead = stripProtocolBlocks(reply);
    return `${lead}${lead ? "\n\n" : ""}${REPAIR_FAILED_NOTE}`;
  };

  try {
    await streamBYOKChat(config, {
      messages,
      signal: controller.signal,
      maxOutputTokens: FOLIO_AI_CONFIG.maxOutputTokens,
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
    const corrected = await repairIfNeeded();
    if (corrected !== null) send({ type: "replace", text: corrected });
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

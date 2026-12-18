/**
 * Reads the messages the app sends for a reply and gets them ready for the AI provider: checks them,
 * puts Folio AI's own instructions and the workspace snapshot first, shortens a long chat to fit, and
 * turns attached files into what the provider accepts.
 *
 * The same code runs on Folio's server (website and signed-in apps) and inside the desktop app
 * (local user), so both treat a message in exactly the same way.
 */
import { estimateTokenCount, FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { fitConversation } from "@/lib/folio-ai/conversation";
import { checkRequestAttachments, inlineTextFiles, mediaAttachments, readAttachments, type Attachment } from "@/lib/folio-ai/attachments";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  attachments?: Attachment[];
}

const MAX_INPUT_TOKENS = FOLIO_AI_CONFIG.maxRequestTokens - FOLIO_AI_CONFIG.maxOutputTokens;
const MAX_INPUT_CHARACTERS = MAX_INPUT_TOKENS * FOLIO_AI_CONFIG.approximateCharactersPerToken;
// The chat the app sends is shortened to fit, never refused. These only stop abuse.
export const MAX_MESSAGES = 40;
export const MAX_MESSAGE_CHARACTERS = 24_000;

const invalid = () => new AIRequestError("The conversation context is invalid.", 400, "invalid_messages");

/**
 * The conversation the app sent, without any "system" message (Folio AI's own instructions and the
 * workspace snapshot are written fresh every time, so every app version behaves the same).
 */
export function readConversation(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_MESSAGES) throw invalid();
  const received: ChatMessage[] = [];
  for (const candidate of raw) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) throw invalid();
    const message = candidate as Record<string, unknown>;
    if (
      (message.role !== "system" && message.role !== "user" && message.role !== "assistant") ||
      typeof message.content !== "string" ||
      message.content.length === 0 ||
      message.content.length > MAX_MESSAGE_CHARACTERS
    ) {
      throw invalid();
    }
    const attachments = message.role === "user" ? readAttachments(message.attachments) : [];
    received.push({ role: message.role, content: message.content, ...(attachments.length ? { attachments } : {}) });
  }
  const history = received.filter(message => message.role !== "system");
  if (history.length === 0 || history[history.length - 1].role !== "user") {
    throw new AIRequestError("A user message is required to generate a response.", 400, "user_message_required");
  }
  return history;
}

/** The messages to send to the provider: the instructions first, then as much of the chat as fits. */
export function prepareReplyMessages(history: ChatMessage[], systemText: string): ChatMessage[] {
  const system: ChatMessage = { role: "system", content: systemText };
  const conversation = fitConversation(history, Math.max(6_000, Math.min(FOLIO_AI_CONFIG.maxContextCharacters, MAX_INPUT_CHARACTERS - system.content.length)));
  const inputTokens = estimateTokenCount([system, ...conversation].map(message => message.content).join("\n"));
  if (inputTokens > MAX_INPUT_TOKENS) {
    throw new AIRequestError("This conversation is too long to send in one request. Start a new chat or shorten the prompt.", 413, "context_too_large");
  }
  checkRequestAttachments(conversation.flatMap(message => message.attachments ?? []));
  return [system, ...conversation.map(message => {
    if (!message.attachments) return message;
    return { role: message.role, content: inlineTextFiles(message.content, message.attachments), attachments: mediaAttachments(message.attachments) };
  })];
}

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

/** Smaller limits for a model with a small memory (Folio AI and Folio AI Lite). */
export interface ReplyLimits {
  /** Everything sent to the model, in tokens (the reply is not counted). */
  maxInputTokens: number;
  /** How much of the chat is kept, in characters. */
  historyCharacters: number;
}

const FILE_CUT_NOTE = "\n[… The rest of this file was left out: it is longer than this model can read at once.]";
const FILE_LEFT_OUT = "[This file was left out: there was no room for it in this chat.]";
/** What the wrapper around each attached file adds (its tag and name). */
const FILE_WRAPPER_CHARACTERS = 80;
/** A file cut shorter than this is not worth sending. */
const SMALLEST_USEFUL_PART = 400;

/**
 * Shortens the text files of a chat so that everything fits a model with a small memory. The newest message gets
 * the room first; what is cut says so, in the file itself, so the model can tell the person.
 */
export function fitTextFiles(conversation: ChatMessage[], characters: number): ChatMessage[] {
  let room = Math.max(0, characters);
  const fitted = conversation.map(message => ({ ...message }));
  for (let index = fitted.length - 1; index >= 0; index--) {
    const files = fitted[index].attachments;
    if (!files?.some(file => file.kind === "text")) continue;
    fitted[index].attachments = files.map(file => {
      if (file.kind !== "text") return file;
      const allowed = room - FILE_WRAPPER_CHARACTERS;
      if (file.data.length <= allowed) { room -= file.data.length + FILE_WRAPPER_CHARACTERS; return file; }
      if (allowed < SMALLEST_USEFUL_PART) { room = Math.max(0, room - FILE_LEFT_OUT.length - FILE_WRAPPER_CHARACTERS); return { ...file, data: FILE_LEFT_OUT }; }
      const kept = file.data.slice(0, Math.max(0, allowed - FILE_CUT_NOTE.length)) + FILE_CUT_NOTE;
      room = 0;
      return { ...file, data: kept };
    });
  }
  return fitted;
}

/** The messages to send to the provider: the instructions first, then as much of the chat as fits. */
export function prepareReplyMessages(history: ChatMessage[], systemText: string, limits?: ReplyLimits): ChatMessage[] {
  const system: ChatMessage = { role: "system", content: systemText };
  const maxTokens = limits?.maxInputTokens ?? MAX_INPUT_TOKENS;
  const maxCharacters = limits ? limits.maxInputTokens * FOLIO_AI_CONFIG.approximateCharactersPerToken : MAX_INPUT_CHARACTERS;
  const room = limits ? Math.min(limits.historyCharacters, maxCharacters - system.content.length) : Math.min(FOLIO_AI_CONFIG.maxContextCharacters, MAX_INPUT_CHARACTERS - system.content.length);
  const kept = fitConversation(history, Math.max(limits ? 800 : 6_000, room));
  const inputTokens = estimateTokenCount([system, ...kept].map(message => message.content).join("\n"));
  if (inputTokens > maxTokens) {
    throw new AIRequestError("This conversation is too long to send in one request. Start a new chat or shorten the prompt.", 413, "context_too_large");
  }
  checkRequestAttachments(kept.flatMap(message => message.attachments ?? []));
  // A small model cannot take a long file whole: the text files are cut to the room that is left.
  const conversation = limits
    ? fitTextFiles(kept, maxCharacters - system.content.length - kept.reduce((total, message) => total + message.content.length, 0))
    : kept;
  return [system, ...conversation.map(message => {
    if (!message.attachments) return message;
    return { role: message.role, content: inlineTextFiles(message.content, message.attachments), attachments: mediaAttachments(message.attachments) };
  })];
}

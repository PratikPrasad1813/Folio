/**
 * Files attached to a message: what is allowed, and how they are checked.
 * Safe for the browser and the server.
 *
 * Folio does not keep attached files. They travel with the request to the AI
 * provider, and a copy stays on the person's own device so follow-up questions
 * still work. Only the file names are saved with the chat.
 */
import { AIRequestError } from "@/lib/folio-ai/errors";

export type AttachmentKind = "image" | "pdf" | "audio" | "text";

export interface Attachment {
  kind: AttachmentKind;
  name: string;
  mime: string;
  /** Base64 for pictures, PDFs and sound; the text itself for text files. */
  data: string;
}

export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENTS_PER_REQUEST = 8;
/** All pictures, PDFs and sound in one request. Hosted servers accept about 4.5 MB per request. */
export const MAX_MEDIA_CHARACTERS = 3_600_000;
export const MAX_TEXT_CHARACTERS = 60_000;

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const AUDIO_TYPES = ["audio/wav", "audio/mpeg"];
export const TEXT_EXTENSIONS = ["txt", "md", "markdown", "csv", "tsv", "json", "yaml", "yml", "xml", "html", "css", "js", "jsx", "ts", "tsx", "py", "java", "c", "h", "cpp", "cs", "go", "rs", "rb", "php", "sh", "sql", "toml", "ini", "log"];

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** A file name that is safe to show and to write inside a message. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f,()<>"]+/g, " ").replace(/\s+/g, " ").trim();
  return (clean.length > 80 ? `${clean.slice(0, 40)}…${clean.slice(-30)}` : clean) || "file";
}

function refuse(message: string): never {
  throw new AIRequestError(message, 400, "invalid_attachment");
}

/** Checks the attachments of one message as received by the server or the desktop app. */
export function readAttachments(value: unknown): Attachment[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) refuse("The attached files could not be read. Remove them and attach them again.");
  if (value.length > MAX_ATTACHMENTS) refuse(`Attach no more than ${MAX_ATTACHMENTS} files to one message.`);
  return value.map(item => {
    const record = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const { kind, mime, data } = record;
    const name = cleanFileName(typeof record.name === "string" ? record.name : "");
    if (typeof data !== "string" || !data || typeof mime !== "string") refuse(`“${name}” could not be read. Remove it and attach it again.`);
    if (kind === "text") {
      if (data.length > MAX_TEXT_CHARACTERS) refuse(`“${name}” is too long. Text files can be up to ${MAX_TEXT_CHARACTERS.toLocaleString("en-US")} characters.`);
      return { kind, name, mime: "text/plain", data };
    }
    const allowed = kind === "image" ? IMAGE_TYPES.includes(mime) : kind === "pdf" ? mime === "application/pdf" : kind === "audio" ? AUDIO_TYPES.includes(mime) : false;
    if (!allowed) refuse(`Folio cannot send “${name}”. Use a picture, a PDF, a WAV or MP3 sound clip, or a text file.`);
    if (data.length > MAX_MEDIA_CHARACTERS || data.length % 4 !== 0 || !BASE64.test(data)) refuse(`“${name}” is too large or damaged. Try a smaller file.`);
    return { kind: kind as AttachmentKind, name, mime, data };
  });
}

/** Refuses a request whose files add up to more than one request can carry. */
export function checkRequestAttachments(all: Attachment[]): void {
  if (all.length > MAX_ATTACHMENTS_PER_REQUEST) refuse("This chat has too many files to send at once. Start a new chat.");
  const media = all.reduce((total, item) => total + (item.kind === "text" ? 0 : item.data.length), 0);
  const text = all.reduce((total, item) => total + (item.kind === "text" ? item.data.length : 0), 0);
  if (media > MAX_MEDIA_CHARACTERS) refuse("The attached files are too large to send together. Attach fewer or smaller files.");
  if (text > MAX_TEXT_CHARACTERS) refuse("The attached text files are too long to send together. Attach fewer or shorter files.");
}

const NOTE = /\n\n\(Attached files: ([^\n]*)\)$/;

/** The message as saved: what was typed, then the names of the files. */
export function withAttachmentNote(text: string, names: string[]): string {
  return names.length ? `${text}\n\n(Attached files: ${names.map(cleanFileName).join(", ")})` : text;
}

export function splitAttachmentNote(content: string): { text: string; names: string[] } {
  const match = NOTE.exec(content);
  if (!match) return { text: content, names: [] };
  return { text: content.slice(0, match.index), names: match[1].split(", ").filter(Boolean) };
}

/** Text files are read by every model: they are written into the message itself. */
export function inlineTextFiles(content: string, attachments: Attachment[]): string {
  const files = attachments.filter(item => item.kind === "text");
  if (!files.length) return content;
  return `${content}\n\n${files.map(file => `<attached-file name="${file.name}">\n${file.data}\n</attached-file>`).join("\n\n")}`;
}

export function mediaAttachments(attachments: Attachment[]): Attachment[] {
  return attachments.filter(item => item.kind !== "text");
}

type Takes = { images: boolean; pdf: boolean; audio: boolean };

/** Why the chosen model cannot take this kind of file, or null when it can. Text files always go. */
export function unsupportedAttachment(kind: AttachmentKind, model: Takes | null): string | null {
  if (kind === "image" && !model?.images) return "This model can’t read pictures. Pick a model with the picture mark, or remove the picture.";
  if (kind === "pdf" && !model?.pdf) return "This model can’t read PDF files. Pick a model with the PDF mark, or remove the file.";
  if (kind === "audio" && !model?.audio) return "This model can’t listen to sound clips. Pick a model with the sound mark, or remove the clip.";
  return null;
}

/**
 * Which files from earlier messages go again with a new one, so the model can still
 * see them: newest first, while they fit in one request and the model can read them.
 */
export function pickEarlierFiles(current: Attachment[], earlier: { id: string; files: Attachment[] }[], model: Takes | null): Map<string, Attachment[]> {
  const chosen = new Map<string, Attachment[]>();
  const size = (kind: AttachmentKind) => (kind === "text" ? "text" : "media");
  const room = { media: MAX_MEDIA_CHARACTERS, text: MAX_TEXT_CHARACTERS };
  for (const file of current) room[size(file.kind)] -= file.data.length;
  let slots = MAX_ATTACHMENTS_PER_REQUEST - current.length;
  for (const message of earlier) {
    for (const file of message.files) {
      if (slots < 1 || file.data.length > room[size(file.kind)] || unsupportedAttachment(file.kind, model)) continue;
      chosen.set(message.id, [...(chosen.get(message.id) ?? []), file]);
      room[size(file.kind)] -= file.data.length;
      slots -= 1;
    }
  }
  return chosen;
}

"use client";

/** Turns a chosen file into an attachment, shrinking large pictures on the way. */
import {
  AUDIO_TYPES, IMAGE_TYPES, MAX_MEDIA_CHARACTERS, MAX_TEXT_CHARACTERS, TEXT_EXTENSIONS,
  cleanFileName, type Attachment, type AttachmentKind,
} from "@/lib/folio-ai/attachments";

const LONGEST_SIDE = 2048;
/** One picture is shrunk until it fits this, so several can be sent together. */
const PICTURE_BUDGET = 900_000;

/** What the file chooser shows for each kind of attachment. */
export const ACCEPT: Record<AttachmentKind, string> = {
  image: IMAGE_TYPES.join(","),
  pdf: "application/pdf,.pdf",
  audio: "audio/wav,audio/mpeg,.wav,.mp3",
  text: TEXT_EXTENSIONS.map(extension => `.${extension}`).join(",") + ",text/plain",
};

function extensionOf(name: string): string {
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
}

/** The kind of attachment a file would be, or null when Folio cannot send it. */
export function kindOfFile(file: { name: string; type: string }): AttachmentKind | null {
  const type = file.type.toLowerCase();
  const extension = extensionOf(file.name);
  if (IMAGE_TYPES.includes(type)) return "image";
  if (type === "application/pdf" || extension === "pdf") return "pdf";
  if (AUDIO_TYPES.includes(type) || ["audio/mp3", "audio/x-wav", "audio/wave"].includes(type) || extension === "wav" || extension === "mp3") return "audio";
  if (TEXT_EXTENSIONS.includes(extension) || type.startsWith("text/")) return "text";
  return null;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function picture(file: File, name: string): Promise<Attachment> {
  const original = async (): Promise<Attachment> => ({ kind: "image", name, mime: file.type, data: await toBase64(file) });
  // Animations would lose their movement if redrawn.
  if (file.type === "image/gif") return original();
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error(`“${name}” is not a picture Folio can open.`);
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest <= LONGEST_SIDE && file.size * 1.34 <= PICTURE_BUDGET) { bitmap.close(); return original(); }

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) { bitmap.close(); return original(); }
  let side = Math.min(LONGEST_SIDE, longest);
  let quality = 0.86;
  for (;;) {
    const scale = side / longest;
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    // Pictures with see-through parts get a white page behind them.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if (data.length <= PICTURE_BUDGET || side <= 768) { bitmap.close(); return { kind: "image", name, mime: "image/jpeg", data }; }
    side = Math.round(side * 0.8);
    quality = 0.8;
  }
}

/** Reads one chosen file. Throws a plain sentence when it cannot be sent. */
export async function readFile(file: File): Promise<Attachment> {
  const name = cleanFileName(file.name || "pasted picture");
  const kind = kindOfFile(file);
  if (!kind) throw new Error(`Folio cannot send “${name}”. Use a picture, a PDF, a WAV or MP3 sound clip, or a text file.`);
  if (kind === "image") return picture(file, name);
  if (kind === "text") {
    if (file.size > MAX_TEXT_CHARACTERS * 4) throw new Error(`“${name}” is too long to send. Text files can be up to ${MAX_TEXT_CHARACTERS.toLocaleString()} characters.`);
    const data = await file.text();
    if (!data.trim()) throw new Error(`“${name}” is empty.`);
    if (data.length > MAX_TEXT_CHARACTERS) throw new Error(`“${name}” is too long to send. Text files can be up to ${MAX_TEXT_CHARACTERS.toLocaleString()} characters.`);
    if (data.includes("\u0000")) throw new Error(`“${name}” is not a text file.`);
    return { kind, name, mime: "text/plain", data };
  }
  if (file.size * 1.34 > MAX_MEDIA_CHARACTERS) throw new Error(`“${name}” is too large. ${kind === "pdf" ? "PDF files" : "Sound clips"} can be up to 2.5 MB.`);
  const mime = kind === "pdf" ? "application/pdf" : extensionOf(file.name) === "wav" || /wav|wave/.test(file.type) ? "audio/wav" : "audio/mpeg";
  return { kind, name, mime, data: await toBase64(file) };
}

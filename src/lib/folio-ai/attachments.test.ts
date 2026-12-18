import test from "node:test";
import assert from "node:assert/strict";
import { checkRequestAttachments, cleanFileName, inlineTextFiles, pickEarlierFiles, readAttachments, splitAttachmentNote, unsupportedAttachment, withAttachmentNote, type Attachment } from "@/lib/folio-ai/attachments";

const picture = { kind: "image", name: "a.png", mime: "image/png", data: "iVBORw0KGgo=" };

test("good files pass, and names are made safe", () => {
  const [file] = readAttachments([{ ...picture, name: "C:\\photos\\my (1), \"best\".png" }]);
  assert.equal(file.name, "my 1 best .png");
  assert.equal(cleanFileName(""), "file");
});

test("unknown types, damaged data and too many files are refused in plain words", () => {
  assert.throws(() => readAttachments([{ ...picture, mime: "application/x-msdownload" }]), /Folio cannot send/);
  assert.throws(() => readAttachments([{ ...picture, data: "not base64!" }]), /too large or damaged/);
  assert.throws(() => readAttachments(Array(6).fill(picture)), /no more than 5/);
  assert.throws(() => checkRequestAttachments([{ kind: "image", name: "a", mime: "image/png", data: "A".repeat(3_600_004) }]), /too large to send together/);
});

test("text files are written into the message so every model can read them", () => {
  const files = readAttachments([{ kind: "text", name: "notes.md", mime: "text/markdown", data: "# Plan" }]);
  assert.equal(inlineTextFiles("Summarise", files), 'Summarise\n\n<attached-file name="notes.md">\n# Plan\n</attached-file>');
});

test("file names saved with a message can be read back", () => {
  const saved = withAttachmentNote("Look at these", ["a.png", "b, c.pdf"]);
  assert.deepEqual(splitAttachmentNote(saved), { text: "Look at these", names: ["a.png", "b c.pdf"] });
  assert.deepEqual(splitAttachmentNote("No files (at all)"), { text: "No files (at all)", names: [] });
});

test("only files the model can read go again, newest first, while they fit", () => {
  const picture = (name: string, size: number): Attachment => ({ kind: "image", name, mime: "image/png", data: "a".repeat(size) });
  const notes: Attachment = { kind: "text", name: "notes.txt", mime: "text/plain", data: "hello" };
  const takes = { images: true, pdf: false, audio: false };
  const chosen = pickEarlierFiles([picture("now.png", 3_000_000)], [{ id: "newer", files: [picture("big.png", 700_000), notes] }, { id: "older", files: [picture("small.png", 500_000)] }], takes);
  assert.deepEqual(chosen.get("newer")?.map(file => file.name), ["notes.txt"]);
  assert.deepEqual(chosen.get("older")?.map(file => file.name), ["small.png"]);
  assert.equal(pickEarlierFiles([], [{ id: "m", files: [picture("a.png", 10)] }], null).size, 0);
  assert.equal(unsupportedAttachment("text", null), null);
  assert.match(unsupportedAttachment("pdf", takes) ?? "", /PDF/);
});

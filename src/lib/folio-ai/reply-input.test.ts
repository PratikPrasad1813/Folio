import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fitTextFiles, prepareReplyMessages, type ChatMessage } from "@/lib/folio-ai/reply-input";
import type { Attachment } from "@/lib/folio-ai/attachments";

const file = (name: string, size: number): Attachment => ({ kind: "text", name, mime: "text/plain", data: "x".repeat(size) });
const user = (content: string, attachments?: Attachment[]): ChatMessage => ({ role: "user", content, ...(attachments ? { attachments } : {}) });

describe("fitTextFiles", () => {
  it("leaves files alone when there is room", () => {
    const fitted = fitTextFiles([user("read this", [file("a.txt", 1_000)])], 5_000);
    assert.equal(fitted[0].attachments?.[0].data.length, 1_000);
  });

  it("cuts a long file to the room that is left and says so inside the file", () => {
    const fitted = fitTextFiles([user("read this", [file("a.txt", 20_000)])], 3_000);
    const data = fitted[0].attachments?.[0].data ?? "";
    assert.ok(data.length <= 3_000, `${data.length}`);
    assert.match(data, /The rest of this file was left out/);
  });

  it("gives the newest message the room first", () => {
    const fitted = fitTextFiles([user("first", [file("old.txt", 2_000)]), { role: "assistant", content: "ok" }, user("second", [file("new.txt", 2_000)])], 2_500);
    assert.equal(fitted[2].attachments?.[0].data.length, 2_000);
    assert.match(fitted[0].attachments?.[0].data ?? "", /left out/);
    assert.ok((fitted[0].attachments?.[0].data.length ?? 0) < 200);
  });

  it("does not change the messages it was given", () => {
    const original = [user("read this", [file("a.txt", 20_000)])];
    fitTextFiles(original, 1_000);
    assert.equal(original[0].attachments?.[0].data.length, 20_000);
  });

  it("never sends a sliver of a file", () => {
    const fitted = fitTextFiles([user("read this", [file("a.txt", 5_000)])], 300);
    assert.match(fitted[0].attachments?.[0].data ?? "", /^\[This file was left out/);
  });

  it("keeps pictures and other files as they are", () => {
    const picture: Attachment = { kind: "image", name: "p.png", mime: "image/png", data: "AAAA" };
    const fitted = fitTextFiles([user("look", [picture, file("a.txt", 9_000)])], 1_000);
    assert.equal(fitted[0].attachments?.[0], picture);
  });
});

describe("prepareReplyMessages with a small model", () => {
  const limits = { maxInputTokens: 6_144, historyCharacters: 1_500 };

  it("keeps a long attached file within the model's memory", () => {
    const system = "s".repeat(12_000);
    const messages = prepareReplyMessages([user("Summarise this PDF", [file("report.pdf", 60_000)])], system, limits);
    const sent = messages.map(message => message.content).join("\n");
    assert.ok(sent.length <= 6_144 * 4, `${sent.length}`);
    assert.match(sent, /<attached-file name="report.pdf">/);
    assert.match(sent, /The rest of this file was left out/);
  });

  it("sends a short file whole", () => {
    const messages = prepareReplyMessages([user("What is in this?", [file("note.txt", 1_200)])], "system", limits);
    assert.ok(messages[1].content.includes("x".repeat(1_200)));
  });

  it("does not shorten files for a big cloud model", () => {
    const messages = prepareReplyMessages([user("Summarise", [file("report.txt", 50_000)])], "system");
    assert.ok(messages[1].content.includes("x".repeat(50_000)));
  });
});

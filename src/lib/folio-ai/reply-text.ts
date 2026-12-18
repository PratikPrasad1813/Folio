/**
 * Cleans up what a model sends back, for providers that differ from the usual.
 * Pure functions: the same code runs on the server and in the desktop app.
 */

const OPEN = "<think>";
const CLOSE = "</think>";

/** A reply is usually a string; a few providers send a list of parts, some of them private "thinking". */
export function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map(part => {
      const item = part as { type?: unknown; text?: unknown } | null;
      return item?.type === "text" && typeof item.text === "string" ? item.text : "";
    })
    .join("");
}

/**
 * Some models write their private reasoning at the start of the reply, between
 * `<think>` and `</think>`. This removes it while the reply streams in, even when
 * a tag arrives split across pieces. Only a block at the very start is removed, so
 * a reply that talks about such a tag later on is left alone.
 */
export function createThinkFilter(emit: (text: string) => void) {
  let state: "start" | "thinking" | "after" | "text" = "start";
  let buffer = "";
  return {
    push(piece: string) {
      if (state === "text") {
        emit(piece);
        return;
      }
      buffer += piece;
      if (state === "start") {
        const trimmed = buffer.trimStart();
        if (trimmed.startsWith(OPEN)) {
          state = "thinking";
          buffer = trimmed.slice(OPEN.length);
        } else if (OPEN.startsWith(trimmed)) {
          return; // it may still turn out to be the tag
        } else {
          state = "text";
          emit(buffer);
          buffer = "";
          return;
        }
      }
      if (state === "thinking") {
        const end = buffer.indexOf(CLOSE);
        if (end < 0) {
          // Keep just enough to recognise a closing tag that arrives in two pieces.
          buffer = buffer.slice(-(CLOSE.length - 1));
          return;
        }
        buffer = buffer.slice(end + CLOSE.length);
        state = "after";
      }
      // Skip the blank lines between the reasoning and the answer.
      const answer = buffer.trimStart();
      buffer = "";
      if (!answer) return;
      state = "text";
      emit(answer);
    },
    /** Call once when the reply is complete. */
    end() {
      if (state === "start" && buffer) emit(buffer);
      buffer = "";
      state = "text";
    },
  };
}

/** The same clean-up for a reply that arrived in one piece. */
export function stripThinking(text: string): string {
  let clean = "";
  const filter = createThinkFilter(piece => { clean += piece; });
  filter.push(text);
  filter.end();
  return clean;
}

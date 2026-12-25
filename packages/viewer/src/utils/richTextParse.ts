export type RichSegment =
  | { type: "text" | "code" | "bold" | "italic"; value: string }
  | { type: "break" };

const INLINE_TOKEN_RE = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*?)\*/g;

/**
 * Pure, XSS-safe inline Markdown tokenizer supporting `code`, **bold**, *italic*, and newlines.
 */
export function parseRichTextSegments(text: string): RichSegment[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const segments: RichSegment[] = [];

  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) {
      segments.push({ type: "break" });
    }
    if (!line) return;

    let lastIndex = 0;
    INLINE_TOKEN_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = INLINE_TOKEN_RE.exec(line)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ type: "text", value: line.slice(lastIndex, match.index) });
      }
      if (match[1] !== undefined) {
        segments.push({ type: "code", value: match[1] });
      } else if (match[2] !== undefined) {
        segments.push({ type: "bold", value: match[2] });
      } else if (match[3] !== undefined) {
        segments.push({ type: "italic", value: match[3] });
      }
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < line.length) {
      segments.push({ type: "text", value: line.slice(lastIndex) });
    }
  });

  return segments;
}

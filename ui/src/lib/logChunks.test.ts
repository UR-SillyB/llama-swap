import { describe, expect, it } from "vitest";
import {
  appendedText,
  countLines,
  filterLogText,
  LOG_BUFFER_LIMIT,
  LOG_CHUNK_LINES,
  LogChunkBuffer,
  normalizeLogFontSize,
  takeLines,
} from "./logChunks";

function lines(from: number, count: number, width = 0): string {
  return Array.from({ length: count }, (_, index) => {
    const line = `line-${from + index}`;
    return `${line}${"x".repeat(Math.max(0, width - line.length))}\n`;
  }).join("");
}

function renderedText(buffer: LogChunkBuffer): string {
  return buffer.visibleChunks.map((chunk) => chunk.text).join("");
}

describe("LogChunkBuffer", () => {
  it("splits a burst into stable chunks of about 200 lines", () => {
    const buffer = new LogChunkBuffer();
    buffer.update(lines(0, 450));

    expect(buffer.visibleChunks.map((chunk) => countLines(chunk.text))).toEqual([200, 200, 50]);
    expect(renderedText(buffer)).toBe(lines(0, 450));
    expect(buffer.visibleChunks[0].id).not.toBe(buffer.visibleChunks[1].id);
  });

  it("changes only the tail chunk when lines are appended", () => {
    const buffer = new LogChunkBuffer();
    buffer.update(lines(0, 250));
    const first = buffer.visibleChunks[0];
    const firstText = first.text;
    const tail = buffer.visibleChunks[1];

    buffer.update(`${lines(0, 250)}${lines(250, 3)}`);

    expect(buffer.visibleChunks[0]).toBe(first);
    expect(buffer.visibleChunks[0].text).toBe(firstText);
    expect(buffer.visibleChunks[1]).toBe(tail);
    expect(renderedText(buffer)).toBe(lines(0, 253));
  });

  it("joins partial lines across events without duplicating text", () => {
    const buffer = new LogChunkBuffer();
    buffer.update("first\npartial");
    buffer.update("first\npartial line\nnext\n");
    expect(renderedText(buffer)).toBe("first\npartial line\nnext\n");

    const fullTail = new LogChunkBuffer();
    fullTail.update(`${lines(0, LOG_CHUNK_LINES - 1)}partial`);
    fullTail.appendData(" line\nafter\n");
    expect(renderedText(fullTail)).toBe(`${lines(0, LOG_CHUNK_LINES - 1)}partial line\nafter\n`);
    expect(fullTail.visibleChunks).toHaveLength(2);
  });

  it("drops whole chunks from the head at the 100 KB cap", () => {
    const buffer = new LogChunkBuffer();
    buffer.update(lines(0, 600, 200));

    expect(buffer.text.length).toBeLessThanOrEqual(LOG_BUFFER_LIMIT);
    expect(buffer.visibleChunks).toHaveLength(2);
    expect(buffer.evictedLines).toBe(200);
    expect(renderedText(buffer)).toBe(buffer.text);
    expect(buffer.text).toBe(lines(200, 400, 200));
  });

  it("counts each evicted line once when a head trim spans whole chunks and part of the next", () => {
    const buffer = new LogChunkBuffer();
    buffer.update(lines(0, 600, 200));
    // The string store removes 250 lines and the first 10 bytes of line 251.
    const trimmed = lines(250, 350, 200).slice(10);
    buffer.update(trimmed);

    expect(buffer.evictedLines).toBe(250);
    expect(buffer.text).toBe(trimmed);
    expect(renderedText(buffer)).toBe(trimmed);
  });

  it("keeps the newest bytes of one oversized unterminated line", () => {
    const buffer = new LogChunkBuffer();
    buffer.update("a".repeat(LOG_BUFFER_LIMIT + 20));
    expect(buffer.text).toHaveLength(LOG_BUFFER_LIMIT);
    expect(buffer.text).toBe("a".repeat(LOG_BUFFER_LIMIT));
  });

  it("handles the string store trimming its head and appending in one update", () => {
    const buffer = new LogChunkBuffer();
    const previous = lines(0, 30, 100);
    buffer.update(previous);
    const stableTail = buffer.visibleChunks[0];

    const next = `${previous.slice(50)}${lines(30, 2, 100)}`;
    buffer.update(next);

    expect(buffer.visibleChunks[0]).toBe(stableTail);
    expect(renderedText(buffer)).toBe(next);
    expect(appendedText(previous, next)).toBe(lines(30, 2, 100));
  });

  it("supports clearing locally and appending only later store data", () => {
    const buffer = new LogChunkBuffer();
    const previous = lines(0, 10);
    buffer.update(previous);
    buffer.clear();

    const next = `${previous}${lines(10, 2)}`;
    const delta = appendedText(previous, next);
    expect(delta).toBe(lines(10, 2));
    buffer.appendData(delta!);

    expect(renderedText(buffer)).toBe(lines(10, 2));
  });

  it("resets when the server replays unrelated history", () => {
    const buffer = new LogChunkBuffer();
    buffer.update("old history\n");
    buffer.update("new history\n");
    expect(renderedText(buffer)).toBe("new history\n");
    expect(appendedText("old history\n", "new history\n")).toBeNull();
  });
});

describe("log line helpers", () => {
  it("takes whole lines and counts a final partial line", () => {
    expect(takeLines("a\nb\nc\n", 2)).toBe("a\nb\n");
    expect(takeLines("abc", 2)).toBe("abc");
    expect(countLines("a\nb\n")).toBe(2);
    expect(countLines("a\nb")).toBe(2);
    expect(countLines("")).toBe(0);
  });

  it("filters lines while preserving the exact visible newlines", () => {
    const input = "keep one\ndrop\nkeep two\n";
    expect(filterLogText(input, "keep")).toEqual({ text: "keep one\nkeep two\n", error: false });
    expect(filterLogText(input, "missing")).toEqual({ text: "", error: false });
    expect(filterLogText(input, "")).toEqual({ text: input, error: false });
  });

  it("maps every legacy font-size preference to the 12/13/14px choices", () => {
    expect(normalizeLogFontSize("xxs")).toBe(12);
    expect(normalizeLogFontSize("xs")).toBe(12);
    expect(normalizeLogFontSize("small")).toBe(13);
    expect(normalizeLogFontSize("normal")).toBe(14);
    expect(normalizeLogFontSize(13)).toBe(13);
    expect(normalizeLogFontSize(undefined)).toBe(12);
  });

  it("returns no text for an invalid regular expression", () => {
    expect(filterLogText("must not leak\n", "[")).toEqual({ text: "", error: true });
  });
});

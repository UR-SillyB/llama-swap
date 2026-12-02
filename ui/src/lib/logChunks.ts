// Incremental log buffering for LogPanel (ui-redesign 8.4). The public log
// stores still expose strings; this buffer turns their append-only snapshots
// into stable chunks so the view highlights and renders only the tail chunk.
export const LOG_CHUNK_LINES = 200;
export const LOG_BUFFER_LIMIT = 100 * 1024;

export interface LogChunk {
  id: number;
  text: string;
}

export class LogChunkBuffer {
  private chunks: LogChunk[] = [];
  private snapshot = "";
  private nextId = 0;
  private droppedLines = 0;
  private dirty = new Set<number>();

  /** Number of complete lines removed by the byte cap, not by 清空. */
  get evictedLines(): number {
    return this.droppedLines;
  }

  /**
   * Ids of chunks whose text changed since the previous call (the growing
   * tail, a partially trimmed head). Lets views keep per-chunk render caches.
   */
  consumeDirtyIds(): number[] {
    const ids = [...this.dirty];
    this.dirty.clear();
    return ids;
  }

  get text(): string {
    return this.snapshot;
  }

  get visibleChunks(): readonly LogChunk[] {
    return this.chunks;
  }

  /** Empty the local view. The next non-empty snapshot starts a new buffer. */
  clear(): void {
    this.chunks = [];
    this.snapshot = "";
  }

  /** Append only newly received data, e.g. after 清空 while the store lives on. */
  appendData(data: string): void {
    if (!data) return;
    this.append(data);
    this.snapshot += data;
    this.enforceLimit();
  }

  /**
   * Consume the latest string-store value. Appends update only the final
   * chunk; truncation at the head drops whole chunks; any other change is a
   * reset (history replay or a different model stream).
   */
  update(next: string): void {
    if (next === this.snapshot) return;

    if (next.startsWith(this.snapshot)) {
      this.append(next.slice(this.snapshot.length));
      this.snapshot = next;
      this.enforceLimit();
      return;
    }

    if (this.snapshot.endsWith(next)) {
      const removed = this.snapshot.slice(0, this.snapshot.length - next.length);
      const evicted = countLines(removed) - (removed.endsWith("\n") ? 0 : 1);
      this.dropBytesFromHead(removed.length, evicted);
      this.snapshot = next;
      this.enforceLimit();
      return;
    }

    // Once the string store reaches its cap it removes head bytes and appends
    // tail bytes in the same update. Preserve the overlapping chunks instead
    // of mistaking that normal case for a history reset.
    const anchor = next.slice(0, 64);
    const removedBytes = anchor ? this.snapshot.indexOf(anchor) : -1;
    if (removedBytes > 0) {
      const kept = this.snapshot.slice(removedBytes);
      if (next.startsWith(kept)) {
        const removed = this.snapshot.slice(0, removedBytes);
        const evicted = countLines(removed) - (removed.endsWith("\n") ? 0 : 1);
        this.dropBytesFromHead(removedBytes, evicted);
        this.snapshot = kept;
        this.append(next.slice(kept.length));
        this.snapshot = next;
        this.enforceLimit();
        return;
      }
    }

    this.chunks = [];
    this.snapshot = "";
    this.append(next);
    this.snapshot = next;
    this.enforceLimit();
  }

  private append(data: string): void {
    if (!data) return;
    let rest = data;
    while (rest) {
      const tail = this.chunks[this.chunks.length - 1];
      if (tail && !tail.text.endsWith("\n")) {
        const newline = rest.indexOf("\n");
        const continuation = newline === -1 ? rest : rest.slice(0, newline + 1);
        tail.text += continuation;
        this.dirty.add(tail.id);
        rest = rest.slice(continuation.length);
        if (!rest) continue;
      }

      const room = tail ? LOG_CHUNK_LINES - countLines(tail.text) : 0;
      if (!tail || room <= 0) {
        const take = takeLines(rest, LOG_CHUNK_LINES);
        this.chunks.push({ id: this.nextId++, text: take });
        rest = rest.slice(take.length);
        continue;
      }

      const take = takeLines(rest, room);
      // An unterminated line belongs to the tail chunk even when the incoming
      // event contains no newline yet.
      tail.text += take || rest;
      this.dirty.add(tail.id);
      rest = take ? rest.slice(take.length) : "";
    }
  }

  private enforceLimit(): void {
    let size = this.snapshot.length;
    while (size > LOG_BUFFER_LIMIT && this.chunks.length > 1) {
      const head = this.chunks[0];
      this.chunks.shift();
      this.droppedLines += countLines(head.text);
      size -= head.text.length;
      this.snapshot = this.snapshot.slice(head.text.length);
    }

    // A single very long line may exceed the cap by itself. Keep the newest
    // bytes, matching the previous string-store behaviour.
    if (size > LOG_BUFFER_LIMIT && this.chunks.length === 1) {
      const overflow = size - LOG_BUFFER_LIMIT;
      const head = this.chunks[0];
      this.droppedLines += countLines(head.text.slice(0, overflow));
      head.text = head.text.slice(overflow);
      this.dirty.add(head.id);
      this.snapshot = this.snapshot.slice(overflow);
    }
  }

  private dropBytesFromHead(bytes: number, evictedLines: number): void {
    let remaining = bytes;
    while (remaining > 0 && this.chunks.length > 0) {
      const head = this.chunks[0];
      if (head.text.length <= remaining) {
        this.chunks.shift();
        remaining -= head.text.length;
      } else {
        head.text = head.text.slice(remaining);
        this.dirty.add(head.id);
        remaining = 0;
      }
    }
    // The caller counted the complete lines in the removed bytes, which
    // already includes every chunk shifted above: add that number once.
    // The fragment left at the head is not a new log entry.
    this.droppedLines += evictedLines;
  }
}

/** Complete lines, including their newline; the final partial line also counts. */
export function countLines(text: string): number {
  if (!text) return 0;
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return text.endsWith("\n") ? count : count + 1;
}

/** Prefix containing at most `limit` logical lines, favouring whole lines. */
export function takeLines(text: string, limit: number): string {
  if (limit <= 0 || !text) return "";
  let index = -1;
  for (let line = 0; line < limit; line++) {
    index = text.indexOf("\n", index + 1);
    if (index === -1) return text;
  }
  return text.slice(0, index + 1);
}

/** New tail between two store snapshots; null means replacement, not append. */
export function appendedText(previous: string, next: string): string | null {
  if (next.startsWith(previous)) return next.slice(previous.length);
  const anchor = next.slice(0, 64);
  const removedBytes = anchor ? previous.indexOf(anchor) : -1;
  if (removedBytes > 0) {
    const kept = previous.slice(removedBytes);
    if (next.startsWith(kept)) return next.slice(kept.length);
  }
  return null;
}

export type LogFontSize = 12 | 13 | 14;

/** Appendix B: legacy names stay readable; new selections are stored as px. */
export function normalizeLogFontSize(value: unknown): LogFontSize {
  if (value === 12 || value === 13 || value === 14) return value;
  if (value === "small") return 13;
  if (value === "normal") return 14;
  // Legacy xxs/xs were 8px/12px; both migrate to the new 12px minimum.
  return 12;
}

/** Exactly what the current filter displays, before ANSI highlighting. */
export function filterLogText(text: string, filter: string): { text: string; error: boolean } {
  if (!filter) return { text, error: false };
  try {
    const regex = new RegExp(filter, "i");
    const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    return { text: lines.filter((line) => regex.test(line)).join(""), error: false };
  } catch {
    return { text: "", error: true };
  }
}

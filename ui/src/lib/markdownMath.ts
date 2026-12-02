const MATH_OPERATORS = /[\\=+*/^_<>|{}\[\]()]/;

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function maskRange(chars: string[], start: number, end: number): void {
  for (let i = start; i < end; i++) {
    if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
  }
}

/** Mask fenced and inline code while preserving offsets and line breaks. */
function maskCode(text: string): string {
  // Use UTF-16 code units so offsets match String#indexOf even after emoji.
  const chars = text.split("");
  const lines = text.split(/(?<=\n)/);
  let offset = 0;
  let fence: { char: string; length: number } | undefined;

  for (const line of lines) {
    const content = line.replace(/[\r\n]+$/, "");
    const fenceMatch = content.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);

    if (fence) {
      maskRange(chars, offset, offset + line.length);
      if (
        fenceMatch &&
        fenceMatch[1][0] === fence.char &&
        fenceMatch[1].length >= fence.length &&
        fenceMatch[2].trim() === ""
      ) {
        fence = undefined;
      }
    } else if (fenceMatch) {
      fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
      maskRange(chars, offset, offset + line.length);
    } else {
      let cursor = 0;
      while (cursor < content.length) {
        const opening = content.indexOf("`", cursor);
        if (opening < 0) break;

        let openingEnd = opening + 1;
        while (content[openingEnd] === "`") openingEnd++;
        const marker = content.slice(opening, openingEnd);
        let closing = content.indexOf(marker, openingEnd);

        while (closing >= 0) {
          const before = closing > 0 ? content[closing - 1] : "";
          const after = content[closing + marker.length];
          if (before !== "`" && after !== "`") break;
          closing = content.indexOf(marker, closing + marker.length);
        }

        if (closing < 0) {
          cursor = openingEnd;
          continue;
        }

        const end = closing + marker.length;
        maskRange(chars, offset + opening, offset + end);
        cursor = end;
      }
    }

    offset += line.length;
  }

  return chars.join("");
}

type DelimiterKind = "inline-dollar" | "display-dollar" | "latex";

function readDelimitedMath(
  text: string,
  start: number,
  opening: string,
  closing: string,
  kind: DelimiterKind,
): { found: boolean; next: number } {
  const contentStart = start + opening.length;
  let cursor = contentStart;

  while (cursor < text.length) {
    const end = text.indexOf(closing, cursor);
    if (end < 0) break;
    const inner = text.slice(contentStart, end);

    if (kind === "inline-dollar" && /[\r\n]/.test(inner)) break;
    if (isEscaped(text, end)) {
      cursor = end + closing.length;
      continue;
    }
    if (
      kind === "inline-dollar" &&
      (text[end - 1] === "$" || text[end + 1] === "$")
    ) {
      cursor = end + 1;
      continue;
    }

    let valid = inner.trim().length > 0;
    if (kind === "inline-dollar") {
      valid &&= inner.trim() === inner && !/[0-9]/.test(text[end + 1] ?? "");
      // Currency and prose containing multiple shell variables commonly have
      // dollar-shaped pairs. Multi-word inline math normally has an operator
      // or a LaTeX command; without one, leave it as ordinary text.
      valid &&= MATH_OPERATORS.test(inner) || !/\s/.test(inner);
    }

    // On an invalid candidate, advance past the opening delimiter rather than
    // the closing dollar so a later, genuine `$x$` can still be recognized.
    return { found: valid, next: valid ? end + closing.length : contentStart };
  }

  return { found: false, next: contentStart };
}

/**
 * Conservatively detects math that needs the KaTeX processor. Code spans,
 * fenced code, escaped dollars, currency, and isolated shell variables do not
 * count as math.
 */
export function hasMathDelimiters(content: string): boolean {
  if (!content || !/[$\\]/.test(content)) return false;
  const text = maskCode(content);

  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\" && !isEscaped(text, i)) {
      const delimiter = text[i + 1];
      if (delimiter === "(" || delimiter === "[") {
        const result = readDelimitedMath(
          text,
          i,
          text.slice(i, i + 2),
          delimiter === "(" ? "\\)" : "\\]",
          "latex",
        );
        if (result.found) return true;
        i = Math.max(i, result.next - 1);
        continue;
      }
    }

    if (text[i] !== "$" || isEscaped(text, i)) continue;
    const display = text[i + 1] === "$" && !isEscaped(text, i + 1);
    const result = readDelimitedMath(
      text,
      i,
      display ? "$$" : "$",
      display ? "$$" : "$",
      display ? "display-dollar" : "inline-dollar",
    );
    if (result.found) return true;
    i = Math.max(i, result.next - 1);
  }

  return false;
}

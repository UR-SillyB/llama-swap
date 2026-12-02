import { describe, expect, it } from "vitest";
import { hasMathDelimiters } from "./markdownMath";

describe("hasMathDelimiters", () => {
  it.each([
    ["inline dollars", "The equation $E = mc^2$ is famous."],
    ["a single variable", "For $x$, differentiate."],
    ["display dollars", "$$\\int_a^b f(x) dx$$"],
    ["multiline display dollars", "$$\nx^2 + y^2\n$$"],
    ["inline LaTeX delimiters", "The equation \\(E = mc^2\\) is famous."],
    ["multiline LaTeX delimiters", "\\[\nx^2 + y^2 = z^2\n\\]"],
    ["math after currency", "$5 and $10, but $x + 1$ is math"],
  ])("detects %s", (_name, content) => {
    expect(hasMathDelimiters(content)).toBe(true);
  });

  it.each([
    ["an empty string", ""],
    ["unpaired dollars", "echo $HOME and $USER"],
    ["currency", "The prices are $5 and $10."],
    ["escaped dollars", "Costs \\$5 and \\$10"],
    ["inline code after an emoji", "😀 Use `$x + 1$` as the delimiter."],
    ["inline code", "Use `$x + 1$` as the delimiter."],
    ["a fenced shell sample", "```bash\necho $HOME $USER\n```"],
    ["a fenced math sample", "~~~markdown\n$$x^2$$\n~~~"],
    ["LaTeX delimiters in inline code", "`\\(x^2\\)`"],
    ["empty delimiters", "$$ $$ and $ $"],
  ])("ignores %s", (_name, content) => {
    expect(hasMathDelimiters(content)).toBe(false);
  });

  it("detects real math after emoji and inline code", () => {
    expect(hasMathDelimiters("😀 `$x$` and $y + 1$")).toBe(true);
  });

  it("detects real math outside a code block", () => {
    expect(hasMathDelimiters("```js\nconst s = '$x$';\n```\n\n$y + 1$")).toBe(true);
  });

  it("resumes detection after a closed fence", () => {
    expect(hasMathDelimiters("```text\n\\[not math\\]\n```\n\\(x\\)")).toBe(true);
  });
});

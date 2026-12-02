import { describe, expect, it, vi } from "vitest";
import type { LanguageFn } from "highlight.js";
import { createMarkdownHighlighter } from "./markdownLanguages";

const fakeRuby: LanguageFn = () => ({
  name: "Ruby",
  aliases: ["rb"],
  keywords: { keyword: "def end" },
  contains: [{ className: "string", begin: /"/, end: /"/ }],
});

describe("createMarkdownHighlighter", () => {
  it("registers only core grammars and preserves their aliases", () => {
    const highlighter = createMarkdownHighlighter();
    for (const language of ["js", "ts", "sh", "py", "html", "yml", "golang"]) {
      expect(highlighter.getLanguage(language), language).toBeDefined();
    }
    expect(highlighter.getLanguage("ruby")).toBeUndefined();
    expect(highlighter.highlight("const x = 1;", "js").html).toContain("hljs-keyword");
  });

  it("shares an uncommon language load and highlights after it resolves", async () => {
    let resolveLanguage!: (grammar: LanguageFn | undefined) => void;
    const loadLanguage = vi.fn(
      () =>
        new Promise<LanguageFn | undefined>((resolve) => {
          resolveLanguage = resolve;
        }),
    );
    const onEnhanced = vi.fn();
    const highlighter = createMarkdownHighlighter({ loadLanguage, onEnhanced });

    const cold = highlighter.highlight('def "x"', "ruby");
    expect(cold.language).toBe("plaintext");
    expect(cold.html).not.toContain("hljs-keyword");
    highlighter.highlight('def "y"', "ruby");
    const readiness = highlighter.prepareLanguage("ruby");
    expect(highlighter.prepareLanguage("ruby")).toBe(readiness);
    await Promise.resolve();
    expect(loadLanguage).toHaveBeenCalledTimes(1);

    resolveLanguage(fakeRuby);
    await expect(readiness).resolves.toBe(true);
    expect(onEnhanced).toHaveBeenCalledTimes(1);

    const enhanced = highlighter.highlight('def "x"', "ruby");
    expect(enhanced.language).toBe("ruby");
    expect(enhanced.html).toContain("hljs-keyword");
    expect(enhanced.html).toContain("hljs-string");
    // Aliases from a dynamically registered grammar work too.
    expect(highlighter.highlight("end", "rb").html).toContain("hljs-keyword");
  });

  it("keeps unknown languages as escaped plaintext without retrying", async () => {
    const loadLanguage = vi.fn().mockResolvedValue(undefined);
    const onEnhanced = vi.fn();
    const highlighter = createMarkdownHighlighter({ loadLanguage, onEnhanced });
    const source = '<img src=x onerror="alert(1)"> & text';

    const cold = highlighter.highlight(source, "not-a-language");
    expect(cold.language).toBe("plaintext");
    expect(cold.html).toBe(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; text",
    );
    await expect(highlighter.prepareLanguage("not-a-language")).resolves.toBe(false);
    highlighter.highlight(source, "not-a-language");
    await highlighter.prepareLanguage("not-a-language");
    expect(loadLanguage).toHaveBeenCalledTimes(1);
    expect(onEnhanced).not.toHaveBeenCalled();
  });

  it("contains loader failures and leaves safe plaintext", async () => {
    const loadLanguage = vi.fn().mockRejectedValue(new Error("chunk failed"));
    const highlighter = createMarkdownHighlighter({ loadLanguage });

    expect(highlighter.highlight("<script>", "ruby").html).toBe("&lt;script&gt;");
    await expect(highlighter.prepareLanguage("ruby")).resolves.toBe(false);
    expect(highlighter.highlight("<script>", "ruby")).toEqual({
      language: "plaintext",
      html: "&lt;script&gt;",
    });
    highlighter.highlight("again", "ruby");
    expect(loadLanguage).toHaveBeenCalledTimes(1);
  });
});

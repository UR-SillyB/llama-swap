import hljs from "highlight.js/lib/core";
import type { LanguageFn } from "highlight.js";
import bash from "highlight.js/lib/languages/bash";
import shell from "highlight.js/lib/languages/shell";
import json from "highlight.js/lib/languages/json";
import yaml from "highlight.js/lib/languages/yaml";
import python from "highlight.js/lib/languages/python";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import go from "highlight.js/lib/languages/go";
import rust from "highlight.js/lib/languages/rust";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import sql from "highlight.js/lib/languages/sql";
import xml from "highlight.js/lib/languages/xml";
import markdown from "highlight.js/lib/languages/markdown";
import diff from "highlight.js/lib/languages/diff";
import plaintext from "highlight.js/lib/languages/plaintext";

const CORE_LANGUAGES = {
  bash,
  shell,
  json,
  yaml,
  python,
  javascript,
  typescript,
  go,
  rust,
  c,
  cpp,
  sql,
  xml,
  markdown,
  diff,
  plaintext,
} satisfies Record<string, LanguageFn>;

// The path is fixed by Vite at build time. Looking up user-provided language
// names in this map ensures a fence can never turn into an arbitrary import.
// The core grammars above are excluded (Vite only takes literal patterns, so
// they are listed one by one): they are already registered, and excluding them
// spares a chunk per file and a build warning per static-and-dynamic import.
// @ts-expect-error Vite adds import.meta.glob; this project omits vite/client types.
const LANGUAGE_MODULES = import.meta.glob<{ default: LanguageFn }>([
  "/node_modules/highlight.js/es/languages/*.js",
  "!/node_modules/highlight.js/es/languages/bash.js",
  "!/node_modules/highlight.js/es/languages/c.js",
  "!/node_modules/highlight.js/es/languages/cpp.js",
  "!/node_modules/highlight.js/es/languages/diff.js",
  "!/node_modules/highlight.js/es/languages/go.js",
  "!/node_modules/highlight.js/es/languages/javascript.js",
  "!/node_modules/highlight.js/es/languages/json.js",
  "!/node_modules/highlight.js/es/languages/markdown.js",
  "!/node_modules/highlight.js/es/languages/plaintext.js",
  "!/node_modules/highlight.js/es/languages/python.js",
  "!/node_modules/highlight.js/es/languages/rust.js",
  "!/node_modules/highlight.js/es/languages/shell.js",
  "!/node_modules/highlight.js/es/languages/sql.js",
  "!/node_modules/highlight.js/es/languages/typescript.js",
  "!/node_modules/highlight.js/es/languages/xml.js",
  "!/node_modules/highlight.js/es/languages/yaml.js",
]);

export type HighlightLanguageLoader = (language: string) => Promise<LanguageFn | undefined>;

const loadLanguageFromModules: HighlightLanguageLoader = async (language) => {
  const load = LANGUAGE_MODULES[`/node_modules/highlight.js/es/languages/${language}.js`];
  if (!load) return undefined;
  return (await load()).default;
};

export interface MarkdownHighlighterOptions {
  loadLanguage?: HighlightLanguageLoader;
  onEnhanced?: () => void;
}

export function createMarkdownHighlighter({
  loadLanguage = loadLanguageFromModules,
  onEnhanced = () => {},
}: MarkdownHighlighterOptions = {}) {
  const highlighter = hljs.newInstance();
  for (const [name, grammar] of Object.entries(CORE_LANGUAGES)) {
    // registerLanguage also installs aliases declared by the grammar (js, ts,
    // sh, py, html, and so on).
    highlighter.registerLanguage(name, grammar);
  }

  const pending = new Map<string, Promise<boolean>>();
  const failed = new Set<string>();

  function normalize(language: string | undefined): string {
    return language?.trim().toLowerCase() ?? "";
  }

  function prepareLanguage(languageName: string): Promise<boolean> {
    const language = normalize(languageName);
    if (!language) return Promise.resolve(false);
    if (highlighter.getLanguage(language)) return Promise.resolve(true);
    if (failed.has(language)) return Promise.resolve(false);
    const existing = pending.get(language);
    if (existing) return existing;

    const request = Promise.resolve()
      .then(() => loadLanguage(language))
      .then((grammar) => {
        if (!grammar) {
          failed.add(language);
          return false;
        }
        if (!highlighter.getLanguage(language)) {
          highlighter.registerLanguage(language, grammar);
          onEnhanced();
        }
        return true;
      })
      .catch(() => {
        // A missing grammar or a failed network import is not exceptional for
        // rendering. Keep the escaped plaintext fallback and do not retry on
        // every streamed token. prepareLanguage can be retried only after a
        // new highlighter instance is created.
        failed.add(language);
        return false;
      });

    pending.set(language, request);
    void request.finally(() => pending.delete(language));
    return request;
  }

  function highlight(text: string, languageName?: string): { html: string; language: string } {
    const requested = normalize(languageName);
    const available = requested && highlighter.getLanguage(requested) ? requested : "";

    if (!available && requested) void prepareLanguage(requested);
    const language = available || "plaintext";
    return {
      html: highlighter.highlight(text, { language }).value,
      language,
    };
  }

  return { highlight, prepareLanguage, getLanguage: highlighter.getLanguage };
}

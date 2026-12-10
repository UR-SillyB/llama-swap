import { Marked } from "marked";
import hljs from "highlight.js";
import katex from "katex";

const renderer = new Marked({
  gfm: true,
  breaks: true,
});

renderer.use({
  renderer: {
    code({ text, lang }: { text: string; lang?: string }) {
      const language = lang && hljs.getLanguage(lang) ? lang : undefined;
      const highlighted = language
        ? hljs.highlight(text, { language }).value
        : hljs.highlightAuto(text).value;
      const label = language || lang || "code";
      return `<div class="relative group my-3"><div class="flex items-center justify-between px-3 py-1 text-[11px] font-mono text-muted-foreground bg-surface-sunken border border-b-0 border-border rounded-t-lg"><span>${escapeHtml(label)}</span></div><pre class="!mt-0 !rounded-t-none"><code class="hljs">${highlighted}</code></pre></div>`;
    },
  },
});

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderLatexSegments(source: string): string {
  // Protect fenced and inline code from math substitution
  const placeholders: string[] = [];
  let safe = source.replace(/```[\s\S]*?```|`[^`\n]+`/g, (match) => {
    const idx = placeholders.push(match) - 1;
    return `@@CODE_PH_${idx}@@`;
  });

  const renderTex = (tex: string, displayMode: boolean) => {
    try {
      return katex.renderToString(tex.trim(), {
        displayMode,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return escapeHtml(tex);
    }
  };

  safe = safe.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => renderTex(tex, true));
  safe = safe.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => renderTex(tex, true));
  safe = safe.replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => renderTex(tex, false));
  safe = safe.replace(/(^|[^\\$])\$([^\s$][^$\n]*?[^\s$]|[^\s$])\$/g, (m, pre, tex) => {
    return `${pre}${renderTex(tex, false)}`;
  });

  return safe.replace(/@@CODE_PH_(\d+)@@/g, (_, idx) => placeholders[Number(idx)] ?? "");
}

export function renderMarkdown(source: string, assetBaseUrl?: string): string {
  if (!source) return "";
  let processed = source;
  if (assetBaseUrl) {
    const base = assetBaseUrl.replace(/\/+$/, "");
    processed = processed.replace(
      /!\[([^\]]*)\]\((?!https?:\/\/|data:|\/)([^)]+)\)/g,
      (_, alt, rel) => `![${alt}](${base}/${rel.replace(/^\.\//, "")})`,
    );
  }
  const withMath = renderLatexSegments(processed);
  const html = renderer.parse(withMath) as string;
  // Strip raw script/iframe tags defensively
  return html.replace(/<(script|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, "");
}

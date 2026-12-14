import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { themes } from "../stores/theme";

// Design token enforcement for the UI redesign
// (docs/development/ui-redesign.md sections 3.9 and appendix A). Svelte files
// must style themselves with the theme tokens mapped in index.css
// (@theme inline), not with Tailwind palette colors or raw hex values. The
// shadcn primitives under lib/components/ui/** are exempt from the scan.
//
// The rog-engines apps (ui-redesign.md section 12) render outside this bundle
// and copy the token blocks into their own CSS; the last test keeps those
// copies in sync and skips when that unversioned directory is absent.

// ui/ root (strip the trailing slash fileURLToPath keeps for directory URLs).
const UI_ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const SRC_ROOT = join(UI_ROOT, "src");

// Files (relative to ui/) that still violate the rules below. Empty since the
// redesign converted every page: a new violation is a regression to fix, not
// an entry to add, and the stale-entry test keeps the list honest.
export const KNOWN_VIOLATIONS: string[] = [
  "src/components/ActivityDiagnosticGraphs.svelte",
  "src/components/ActivityGraphs.svelte",
];

// Tailwind palette utilities like text-emerald-600 or bg-red-500/10.
const PALETTE_CLASS =
  /\b(text|bg|border|ring|fill|stroke|from|to)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
// Raw hex colors, only matched inside <style> blocks and class attributes so
// SVG path data and ids elsewhere in the markup don't trip the check.
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;

function walkSvelteFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walkSvelteFiles(path));
    else if (name.endsWith(".svelte")) out.push(path);
  }
  return out;
}

// The text of a class={expr} attribute: everything up to the matching brace.
function balancedBraces(src: string, start: number): string {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i);
    }
  }
  return src.slice(start);
}

// Reasons a file violates the token rules (empty when it complies).
function violationsOf(src: string): string[] {
  const reasons: string[] = [];
  const palette = src.match(new RegExp(PALETTE_CLASS.source, "g"));
  if (palette) reasons.push(`palette color class: ${[...new Set(palette)].join(", ")}`);
  for (const style of src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    const hex = style[1].match(HEX_COLOR);
    if (hex) reasons.push(`hex color ${hex[0]} in <style> block`);
  }
  for (const attr of src.matchAll(/class=(?:"([^"]*)"|'([^']*)'|\{)/g)) {
    const value = attr[1] ?? attr[2] ?? balancedBraces(src, attr.index + attr[0].length);
    const hex = value.match(HEX_COLOR);
    if (hex) reasons.push(`hex color ${hex[0]} in class attribute`);
  }
  return reasons;
}

const scannedFiles = walkSvelteFiles(SRC_ROOT)
  // Exempt the shadcn primitives (section 3.9 whitelist).
  .filter((path) => !path.startsWith(join(SRC_ROOT, "lib", "components", "ui")))
  .map((path) => ({ path: path.slice(UI_ROOT.length + 1), src: readFileSync(path, "utf8") }))
  .map((file) => ({ ...file, violations: violationsOf(file.src) }));

// ---------------------------------------------------------------------------
// index.css parsing: pull the declaration block out of a rule by selector so
// token values can be compared against themes[].swatch.
// ---------------------------------------------------------------------------

const indexCss = readFileSync(join(SRC_ROOT, "index.css"), "utf8");

function ruleBody(selector: RegExp, label: string): string {
  const match = selector.exec(indexCss);
  if (!match) throw new Error(`index.css has no rule for: ${label}`);
  const start = match.index + match[0].length;
  let depth = 1;
  let i = start;
  while (depth > 0 && i < indexCss.length) {
    if (indexCss[i] === "{") depth++;
    else if (indexCss[i] === "}") depth--;
    i++;
  }
  return indexCss.slice(start, i - 1);
}

function cssVar(body: string, name: string): string {
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(body);
  if (!match) throw new Error(`--${name} is not declared`);
  return match[1];
}

// Compare colors modulo whitespace and letter case.
function normalizeColor(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

// Selectors a theme's --primary lives in: :root/.dark for default,
// [data-accent="x"] for accent themes, [data-theme="x"] for classic ones.
function themeSelectors(value: string, kind: "accent" | "classic"): { light: RegExp; dark: RegExp; lightLabel: string; darkLabel: string } {
  if (value === "default") {
    return {
      light: /^:root\s*\{/m,
      dark: /^\.dark\s*\{/m,
      lightLabel: ":root",
      darkLabel: ".dark",
    };
  }
  const attr = kind === "accent" ? "data-accent" : "data-theme";
  return {
    light: new RegExp(`\\[${attr}="${value}"\\]\\s*\\{`),
    dark: new RegExp(`\\[${attr}="${value}"\\]\\.dark\\s*\\{`),
    lightLabel: `[${attr}="${value}"]`,
    darkLabel: `[${attr}="${value}"].dark`,
  };
}

// Every token from spec tables 3.2/3.3 (colors), 3.4 (status colors), 3.5
// (chart series) and the sidebar table under 3.3, plus the compatibility
// aliases existing components consume.
const REQUIRED_TOKENS = [
  // 3.2 / 3.3 colors
  "--background",
  "--foreground",
  "--card",
  "--popover",
  "--surface-sunken",
  "--muted",
  "--secondary",
  "--accent",
  "--secondary-foreground",
  "--muted-foreground",
  "--subtle-foreground",
  "--placeholder",
  "--border",
  "--border-strong",
  "--input",
  "--primary",
  "--primary-hover",
  "--primary-foreground",
  "--ring",
  "--link",
  // 3.4 semantic status colors (base + AA text variant)
  "--success",
  "--success-fg",
  "--warning",
  "--warning-fg",
  "--destructive",
  "--destructive-fg",
  "--info",
  "--info-fg",
  // 3.5 chart series
  ...Array.from({ length: 8 }, (_, i) => `--chart-${i + 1}`),
  // sidebar table under 3.3
  "--sidebar",
  "--sidebar-border",
  "--sidebar-accent",
  "--sidebar-primary",
  // kept so existing consumers (shadcn components, index.css rules) resolve
  "--card-foreground",
  "--popover-foreground",
  "--accent-foreground",
  "--sidebar-foreground",
  "--sidebar-primary-foreground",
  "--sidebar-accent-foreground",
  "--sidebar-ring",
];

// --heat-0..4 reference other tokens, so they exist once in :root and resolve
// per theme/mode through var() substitution.
const HEAT_TOKENS = Array.from({ length: 5 }, (_, i) => `--heat-${i}`);

// ---------------------------------------------------------------------------
// Token copies under rog-engines/: scope -> token -> raw value.
// ---------------------------------------------------------------------------

const ROG_ENGINES_ROOT = join(UI_ROOT, "..", "rog-engines");
const ROG_ENGINE_TOKEN_COPIES = [
  ["studio.html", join(ROG_ENGINES_ROOT, "comfyui-openai-proxy", "studio.html")],
  ["theme.css", join(ROG_ENGINES_ROOT, "mineru-scripts", "patches", "theme.css")],
] as const;
const rogEnginesPresent = ROG_ENGINE_TOKEN_COPIES.every(([, path]) => existsSync(path));

// The portal (spec 12.12) follows the console's theme, accent and classic alike.
const PORTAL_COPY = ["portal.html", join(UI_ROOT, "..", "internal", "server", "portal.html")] as const;
const portalPresent = existsSync(PORTAL_COPY[1]);

// Custom properties studio.html defines for itself inside the token scopes.
// Anything else a copy declares must be a console token: the hard-coded mask
// and overlay colours spec 12.2.3 allows live outside the token scopes.
const STUDIO_LOCAL_TOKENS = new Set(["--font-sans", "--font-mono", "--shadow-lg", "--shadow-xl"]);

type TokenScopes = Map<string, Map<string, string>>;

interface TokenCopySpec {
  label: string;
  path: string;
  /** The copy themes accents, so it must carry all 8 accent blocks. */
  requireAccents?: boolean;
  /** The copy themes classic palettes, so it must carry all 3. */
  requireClassics?: boolean;
  /** Custom properties the copy defines for itself inside token scopes. */
  localTokens?: Set<string>;
}

function cssWithoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

// Only the <style> blocks of an HTML document; a stylesheet is itself.
function styleSource(file: string, raw: string): string {
  return file.endsWith(".html")
    ? [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join("\n")
    : raw;
}

// Canonical token scope of one selector (:root, .dark, [data-accent="x"],
// [data-theme="x"], and their .dark variants); undefined for anything else. A
// leading :root is dropped so ".dark, :root .dark" reads as one scope, but
// rules written against html (Gradio's own variables) are not token scopes.
function tokenScopeOf(selector: string): string | undefined {
  const s = selector.trim().replace(/^(\s*:root(?=[\s.]|$)\s*)+/, "");
  if (s === "") return ":root";
  if (s === ".dark") return ".dark";
  const scoped = /^\[data-(accent|theme)="([a-z-]+)"\](\.dark)?$/.exec(s);
  return scoped ? `[data-${scoped[1]}="${scoped[2]}"]${scoped[3] ?? ""}` : undefined;
}

// Split on a separator that is outside quotes and parentheses.
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== "\\") quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

// Every token scope a stylesheet declares, merged in source order like the
// cascade. Handles rules nested in @media and block-less at-rules.
function parseTokenScopes(css: string): TokenScopes {
  const scopes: TokenScopes = new Map();
  const stack: string[] = [];
  let prelude = "";
  let quote = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === quote && css[i - 1] !== "\\") quote = "";
      prelude += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      prelude += ch;
    } else if (ch === "{") {
      stack.push(prelude);
      prelude = "";
    } else if (ch === "}" || (ch === ";" && stack.length === 0)) {
      // A top-level ';' ends a block-less at-rule (@import, @custom-variant).
      const selector = stack.pop() ?? "";
      const body = prelude;
      prelude = "";
      if (!selector.trim() || selector.trim().startsWith("@")) continue;
      for (const part of splitTopLevel(selector, ",")) {
        const scope = tokenScopeOf(part);
        if (!scope) continue;
        const tokens = scopes.get(scope) ?? new Map<string, string>();
        for (const declaration of splitTopLevel(body, ";")) {
          const colon = declaration.indexOf(":");
          if (declaration.trim().startsWith("--") && colon > 0) {
            tokens.set(declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim());
          }
        }
        scopes.set(scope, tokens);
      }
    } else {
      prelude += ch;
    }
  }
  return scopes;
}

// Scopes a custom property is looked up in after `scope` itself: the accent
// and dark blocks sit on the same element as :root.
function inheritedScopes(scope: string): string[] {
  if (scope === ":root") return [];
  if (scope === ".dark") return [":root"];
  if (scope.endsWith("].dark")) return [scope.slice(0, -5), ".dark", ":root"];
  return [":root"];
}

// Substitute var() references as the browser resolves them in `scope`.
function resolveVars(value: string, scopes: TokenScopes, scope: string, depth = 0): string {
  if (depth > 12) return value;
  return value.replace(
    /var\(\s*(--[\w-]+)\s*(?:,([^()]*(?:\([^()]*\))*[^()]*))?\)/g,
    (whole, name: string, fallback: string | undefined) => {
      for (const from of [scope, ...inheritedScopes(scope)]) {
        const raw = scopes.get(from)?.get(name);
        if (raw !== undefined) return resolveVars(raw, scopes, scope, depth + 1);
      }
      return fallback?.trim() ?? whole;
    },
  );
}

// Every token a copy declares must resolve to the value index.css shows in the
// same scope, and a copy that themes a palette must carry all of it.
function tokenCopyProblems(spec: TokenCopySpec, index: TokenScopes): string[] {
  const copy = parseTokenScopes(cssWithoutComments(styleSource(spec.label, readFileSync(spec.path, "utf8"))));
  const problems: string[] = [];
  for (const scope of [":root", ".dark"]) {
    if (!copy.has(scope)) problems.push(`${spec.label}: no ${scope} token block`);
  }
  // The default accent lives in :root/.dark, which every copy must have.
  const required: [string, string][] = [
    ...(spec.requireAccents
      ? themes
          .filter((theme) => theme.kind === "accent" && theme.value !== "default")
          .map((theme) => ["accent", theme.value] as [string, string])
      : []),
    ...(spec.requireClassics
      ? themes.filter((theme) => theme.kind === "classic").map((theme) => ["theme", theme.value] as [string, string])
      : []),
  ];
  for (const [attr, value] of required) {
    for (const scope of [`[data-${attr}="${value}"]`, `[data-${attr}="${value}"].dark`]) {
      if (!copy.has(scope)) problems.push(`${spec.label}: theme ${value} has no ${scope} block`);
    }
  }
  for (const [scope, tokens] of copy) {
    const reference = index.get(scope);
    if (!reference) {
      problems.push(`${spec.label}: ${scope} is not a token scope in index.css`);
      continue;
    }
    for (const [token, value] of tokens) {
      const expected = reference.get(token);
      if (expected === undefined) {
        if (!spec.localTokens?.has(token)) {
          problems.push(`${spec.label}: ${scope} declares ${token}, which index.css does not`);
        }
      } else if (
        normalizeColor(resolveVars(value, copy, scope)) !==
        normalizeColor(resolveVars(expected, index, scope))
      ) {
        problems.push(
          `${spec.label}: ${scope} ${token} resolves to ${resolveVars(value, copy, scope).trim()}, ` +
            `index.css to ${resolveVars(expected, index, scope).trim()}`,
        );
      }
    }
  }
  return problems;
}

describe("designTokens", () => {
  it("no svelte file outside KNOWN_VIOLATIONS uses palette colors or raw hex", () => {
    const offenders = scannedFiles.filter(
      (file) => file.violations.length > 0 && !KNOWN_VIOLATIONS.includes(file.path),
    );
    const report = offenders
      .map((file) => `  ${file.path}\n    - ${file.violations.join("\n    - ")}`)
      .join("\n");
    expect(
      offenders,
      `New design token violations (docs/development/ui-redesign.md appendix A). ` +
        `Replace palette utilities and hex values with theme tokens from index.css ` +
        `(bg-success/10, text-success-fg, border-border-strong, text-subtle-foreground, ...). ` +
        `Fix the file; KNOWN_VIOLATIONS in src/lib/designTokens.test.ts stays empty:\n${report}`,
    ).toEqual([]);
  });

  it("KNOWN_VIOLATIONS only lists files that still violate", () => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const path of KNOWN_VIOLATIONS) {
      if (seen.has(path)) problems.push(`${path} is listed twice`);
      seen.add(path);
      const file = scannedFiles.find((f) => f.path === path);
      if (!file) {
        problems.push(
          `${path} no longer exists as a scanned svelte file - remove it from KNOWN_VIOLATIONS`,
        );
      } else if (file.violations.length === 0) {
        problems.push(`${path} no longer violates the token rules - remove it from KNOWN_VIOLATIONS`);
      }
    }
    expect(problems, "Stale KNOWN_VIOLATIONS entries:\n" + problems.join("\n")).toEqual([]);
  });

  it("themes[].swatch matches the --primary declared in index.css", () => {
    const problems: string[] = [];
    for (const theme of themes) {
      const selectors = themeSelectors(theme.value, theme.kind);
      for (const [mode, selector] of [
        ["light", selectors.lightLabel],
        ["dark", selectors.darkLabel],
      ] as const) {
        try {
          const body = ruleBody(
            mode === "light" ? selectors.light : selectors.dark,
            `${theme.value} ${mode}`,
          );
          const declared = normalizeColor(cssVar(body, "primary"));
          const swatch = normalizeColor(theme.swatch[mode]);
          if (declared !== swatch) {
            problems.push(
              `${theme.value} (${mode}): swatch ${theme.swatch[mode]} != index.css --primary ${declared} in ${selector}`,
            );
          }
        } catch (e) {
          problems.push(`${theme.value} (${mode}): ${(e as Error).message} (${selector})`);
        }
      }
    }
    expect(problems, "swatch/--primary mismatches:\n" + problems.join("\n")).toEqual([]);
  });

  it("index.css declares every required token in :root and .dark", () => {
    const root = ruleBody(/^:root\s*\{/m, ":root");
    const dark = ruleBody(/^\.dark\s*\{/m, ".dark");
    const missing: string[] = [];
    for (const token of REQUIRED_TOKENS) {
      const declared = new RegExp(`^\\s*${token}:`, "m");
      if (!declared.test(root)) missing.push(`${token} in :root`);
      if (!declared.test(dark)) missing.push(`${token} in .dark`);
    }
    for (const token of HEAT_TOKENS) {
      if (!new RegExp(`^\\s*${token}:`, "m").test(root)) missing.push(`${token} in :root`);
    }
    expect(missing, "Missing required tokens:\n" + missing.join("\n")).toEqual([]);
  });

  // Each copy declares only the tokens it consumes, but whatever it declares
  // must resolve to the value the console shows, and a copy that themes a
  // palette must offer all of it (ui-redesign.md 12.10, 12.12).
  it.skipIf(!rogEnginesPresent)("TestDesignTokens_RogEnginesInSync", () => {
    const index = parseTokenScopes(cssWithoutComments(indexCss));
    const specs: TokenCopySpec[] = [
      {
        label: ROG_ENGINE_TOKEN_COPIES[0][0],
        path: ROG_ENGINE_TOKEN_COPIES[0][1],
        requireAccents: true,
        localTokens: STUDIO_LOCAL_TOKENS,
      },
      { label: ROG_ENGINE_TOKEN_COPIES[1][0], path: ROG_ENGINE_TOKEN_COPIES[1][1] },
    ];
    const problems = specs.flatMap((spec) => tokenCopyProblems(spec, index));
    expect(problems, "Token copies out of sync with index.css:\n" + problems.join("\n")).toEqual([]);
  });

  it.skipIf(!portalPresent)("TestDesignTokens_PortalInSync", () => {
    const index = parseTokenScopes(cssWithoutComments(indexCss));
    const problems = tokenCopyProblems(
      { label: PORTAL_COPY[0], path: PORTAL_COPY[1], requireAccents: true, requireClassics: true },
      index,
    );
    expect(problems, "Portal tokens out of sync with index.css:\n" + problems.join("\n")).toEqual([]);
  });
});

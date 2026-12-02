#!/usr/bin/env node
// Size report for the built UI in internal/server/ui_dist.
//
// Prints the raw and brotli size of every asset, then the two totals the
// redesign spec (docs/development/ui-redesign.md §2 and §8.2) sets budgets
// for:
//
//   首次访问 /   index.html + everything it references (the app shell) +
//                the chunks the "/" route loads immediately (Activity,
//                ActivityTable) + the favicon it links.
//   在线测试增量  the chunks first opened with /playground.
//
// Sizes come from the pre-compressed ".br" sibling the build writes; files
// without one (already-compressed formats) are compressed in memory so every
// row has a comparable number.
//
// Exits 1 when the first visit to "/" exceeds FIRST_VISIT_BUDGET_KB. Run
// `npm run build` first. Usage: node scripts/size-report.mjs

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlibConstants } from "node:zlib";

const DIST = fileURLToPath(new URL("../../internal/server/ui_dist/", import.meta.url));
const ASSETS = join(DIST, "assets");

// Budget from §2: 首次访问 `/` 的传输量（冷缓存，br）≤ 180KB.
const FIRST_VISIT_BUDGET_KB = 180;

// Chunks the "/" route pulls in on first render, and the ones /playground
// pulls in, matched on the file name prefix Vite gives the chunk.
const HOME_PREFIXES = ["Activity-", "ActivityTable-"];
const PLAYGROUND_PREFIXES = ["Playground-", "playground-models", "playgroundInterface", "markdown"];
const HELP_PREFIXES = ["Help-", "DocsInterface", "docsSuggestions"];

const ALREADY_COMPRESSED = /\.(br|gz|png|jpe?g|gif|webp|avif|ico|woff2?)$/i;

function kb(bytes) {
  return (bytes / 1024).toFixed(1).padStart(7) + " KB";
}

function brotliSize(file) {
  const sibling = file + ".br";
  if (existsSync(sibling)) return statSync(sibling).size;
  return brotliCompressSync(readFileSync(file), {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
}

// Asset paths index.html pulls in before the app can render.
function shellAssets(html) {
  const refs = new Set();
  const patterns = [
    /<script\b[^>]*\bsrc="\.?\/?([^"]+)"/g,
    /<link\b[^>]*\brel="modulepreload"[^>]*\bhref="\.?\/?([^"]+)"/g,
    /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\.?\/?([^"]+)"/g,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) refs.add(match[1].replace(/^\.\//, ""));
  }
  return refs;
}

function faviconFrom(html) {
  const icons = [...html.matchAll(/<link\b[^>]*\brel="icon"[^>]*\bhref="\.?\/?([^"]+)"/g)].map((m) =>
    m[1].replace(/^\.\//, ""),
  );
  // With several candidates the browser picks one; count the largest so the
  // total never understates what a cold visit can transfer.
  return icons.sort((a, b) => statSync(join(DIST, b)).size - statSync(join(DIST, a)).size)[0];
}

function groupOf(name) {
  if (HOME_PREFIXES.some((p) => name.startsWith(p))) return "home";
  if (PLAYGROUND_PREFIXES.some((p) => name.startsWith(p))) return "playground";
  if (HELP_PREFIXES.some((p) => name.startsWith(p))) return "help";
  return "other";
}

function listAssets() {
  if (!existsSync(ASSETS)) {
    console.error(`no assets directory at ${ASSETS}; run \`npm run build\` first`);
    process.exit(2);
  }
  return readdirSync(ASSETS)
    .filter((name) => !/\.(br|gz)$/i.test(name))
    .map((name) => {
      const file = join(ASSETS, name);
      return { name, raw: statSync(file).size, br: brotliSize(file) };
    })
    .sort((a, b) => b.br - a.br);
}

function printTable(title, rows) {
  console.log(`\n${title}`);
  console.log("   raw        br   asset");
  for (const row of rows) console.log(`${kb(row.raw)}  ${kb(row.br)}  ${row.name}`);
  const raw = rows.reduce((sum, r) => sum + r.raw, 0);
  const br = rows.reduce((sum, r) => sum + r.br, 0);
  console.log(`${kb(raw)}  ${kb(br)}  = ${rows.length} 个文件`);
  return { raw, br };
}

function main() {
  const html = readFileSync(join(DIST, "index.html"), "utf8");
  const shell = shellAssets(html);
  const favicon = faviconFrom(html);

  const assets = listAssets();
  const byGroup = { shell: [], home: [], playground: [], help: [], other: [] };
  for (const asset of assets) {
    byGroup[shell.has(`assets/${asset.name}`) ? "shell" : groupOf(asset.name)].push(asset);
  }

  const document = { name: "index.html", raw: statSync(join(DIST, "index.html")).size, br: brotliSize(join(DIST, "index.html")) };
  const icon = { name: favicon, raw: statSync(join(DIST, favicon)).size, br: ALREADY_COMPRESSED.test(favicon) ? statSync(join(DIST, favicon)).size : brotliSize(join(DIST, favicon)) };

  console.log(`UI size report (${DIST})`);
  const t = {
    document: printTable("文档", [document]),
    shell: printTable("应用外壳（index.html 引用，首屏必须加载）", byGroup.shell),
    home: printTable("首页路由（/ 立即加载）", byGroup.home),
    favicon: printTable("favicon（index.html 里最大的一个候选）", [icon]),
    playground: printTable("在线测试增量（首次打开 /playground）", byGroup.playground),
    help: printTable("帮助增量（首次打开 /help）", byGroup.help),
    other: printTable("其他按需加载的代码块", byGroup.other),
  };

  const firstVisit = t.document.br + t.shell.br + t.home.br + t.favicon.br;
  console.log("\n合计（br）");
  console.log(`  首次访问 /        ${kb(firstVisit)}   预算 ≤ ${FIRST_VISIT_BUDGET_KB} KB`);
  console.log(`  在线测试增量      ${kb(t.playground.br)}`);
  console.log(`  帮助增量          ${kb(t.help.br)}`);
  console.log(
    "\n注：首次访问只统计 index.html 引用、首页路由和 favicon。" +
      "\n    App.svelte 若在启动时立刻 import() 其他页面，那部分要加到首次访问里。",
  );

  if (firstVisit > FIRST_VISIT_BUDGET_KB * 1024) {
    console.error(`\n首次访问 / 超出预算 ${FIRST_VISIT_BUDGET_KB} KB`);
    process.exit(1);
  }
}

main();

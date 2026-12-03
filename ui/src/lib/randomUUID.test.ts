import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "./randomUUID";

const UI_ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const SRC_ROOT = join(UI_ROOT, "src");
const realCrypto = globalThis.crypto;

// v4: version nibble 4, variant nibble 8..b.
const V4_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("randomUUID", () => {
  it("uses the platform implementation in a secure context", () => {
    vi.stubGlobal("crypto", {
      randomUUID: () => "secure-id",
      getRandomValues: realCrypto.getRandomValues.bind(realCrypto),
    });
    expect(randomUUID()).toBe("secure-id");
  });

  // Plain-http LAN origins are not secure contexts: randomUUID is undefined
  // there while getRandomValues remains available.
  it("builds a v4 UUID from getRandomValues without the platform method", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: realCrypto.getRandomValues.bind(realCrypto),
    });
    const ids = new Set(Array.from({ length: 20 }, () => randomUUID()));
    expect(ids.size).toBe(20);
    for (const id of ids) expect(id).toMatch(V4_UUID);
  });

  it("still returns unique ids without any crypto API", () => {
    vi.stubGlobal("crypto", {});
    const first = randomUUID();
    const second = randomUUID();
    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThan(8);
  });
});

// Guard against reintroducing the crash: calling the browser API directly
// throws in component initialisation on plain http.
describe("randomUUID usage", () => {
  it("no source calls crypto.randomUUID outside the helper", () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(svelte|ts)$/.test(name)) files.push(path);
      }
    };
    walk(SRC_ROOT);

    const offenders = files
      .filter((path) => !path.endsWith("randomUUID.ts") && !path.endsWith("randomUUID.test.ts"))
      .filter((path) => readFileSync(path, "utf8").includes("crypto.randomUUID"))
      .map((path) => path.slice(UI_ROOT.length + 1));

    expect(
      offenders,
      "Use randomUUID() from $lib/randomUUID instead of crypto.randomUUID, which " +
        "is undefined on plain-http LAN origins:\n" + offenders.join("\n"),
    ).toEqual([]);
  });
});

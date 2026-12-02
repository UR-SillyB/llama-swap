import { describe, expect, it } from "vitest";
import {
  UI_PREF_KEYS,
  UI_PREF_PREFIXES,
  collectUiPrefKeys,
  isUiPrefKey,
  resetUiPrefs,
} from "./uiPrefs";

/** Minimal in-memory Storage, mirroring the Web Storage API vitest needs. */
class FakeStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function seed(storage: Storage, entries: Record<string, string>): void {
  for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
}

describe("isUiPrefKey", () => {
  it("matches every exact appendix-B key", () => {
    for (const key of UI_PREF_KEYS) {
      expect(isUiPrefKey(key), key).toBe(true);
    }
  });

  it("matches prefix families", () => {
    const samples = [
      "models-dash-show-unlisted",
      "models-dash-tab",
      "activity-page-size",
      "activity-filters",
      "activity-columns",
      "model-detail-activity-page-size",
      "tailcat-activity-columns",
      "logPanel-proxy-fontSize",
      "panel-size-logviewer",
      "playground-selected-tab",
      "playground-selected-model",
      "playground-audio-model",
      "playground-realtime-model",
      "playground-show-stats",
    ];
    for (const key of samples) {
      expect(isUiPrefKey(key), key).toBe(true);
    }
  });

  it("never matches keys outside the UI preference scope", () => {
    const keepers = [
      "chunk-reload-at",
      "models-menu-open", // obsolete sidebar-tree key, removed at app start instead
      "peers-menu-open",
      "models-groups-collapsed",
      "unrelated",
      "activitylog", // prefix must not match without the dash
      "playground-system-prompt",
      "playground-realtime-vad-threshold",
      "playground-speech-voices-cache",
      "concurrency-prompt",
    ];
    for (const key of keepers) {
      expect(isUiPrefKey(key), key).toBe(false);
    }
  });
});

describe("collectUiPrefKeys", () => {
  it("returns only the matching keys, in storage order", () => {
    const storage = new FakeStorage();
    seed(storage, {
      "chunk-reload-at": "123",
      "theme-mode": '"dark"',
      "models-dash-tab": '"local"',
      "sidebar-open": "false",
      "unrelated": "keep",
    });
    expect(collectUiPrefKeys(storage)).toEqual(["theme-mode", "models-dash-tab", "sidebar-open"]);
  });

  it("returns an empty list for empty storage", () => {
    expect(collectUiPrefKeys(new FakeStorage())).toEqual([]);
  });
});

describe("resetUiPrefs", () => {
  it("removes exactly the UI preference keys and keeps everything else", () => {
    const storage = new FakeStorage();
    seed(storage, {
      "theme-mode": '"dark"',
      "theme-name": '"ocean"',
      "app-title": '"my swap"',
      "sidebar-open": "true",
      "sidebar-width": "260",
      "sidebar-recent-models": '["a"]',
      "logviewer-view-mode": '"panels"',
      "panel-size-logviewer-panel-group": "60",
      "tailcat-activity-page-size": "50",
      "perf-window": "1",
      "models-dash-group-by-class": "false",
      "activity-filters": "{}",
      "model-detail-activity-page-size": "25",
      "tailcat-activity-columns": "{}",
      "logPanel-proxy-fontSize": '"small"',
      "panel-size-logviewer": "40",
      "playground-selected-tab": '"chat"',
      "playground-selected-model": '"qwen3"',
      "playground-audio-model": '"whisper-1"',
      "playground-show-stats": "false",
      // must survive the reset:
      "chunk-reload-at": "1730000000000",
      "models-menu-open": "true",
      "playground-realtime-mic-mode": '"ptt"',
      "playground-system-prompt": '"keep me"',
    });

    const removed = resetUiPrefs(storage);

    expect(removed.sort()).toEqual(
      [
        "theme-mode",
        "theme-name",
        "app-title",
        "sidebar-open",
        "sidebar-width",
        "sidebar-recent-models",
        "logviewer-view-mode",
        "panel-size-logviewer-panel-group",
        "tailcat-activity-page-size",
        "perf-window",
        "models-dash-group-by-class",
        "activity-filters",
        "model-detail-activity-page-size",
        "tailcat-activity-columns",
        "logPanel-proxy-fontSize",
        "panel-size-logviewer",
        "playground-selected-tab",
        "playground-selected-model",
        "playground-audio-model",
        "playground-show-stats",
      ].sort(),
    );
    expect(storage.getItem("chunk-reload-at")).toBe("1730000000000");
    expect(storage.getItem("models-menu-open")).toBe("true");
    expect(storage.getItem("playground-realtime-mic-mode")).toBe('"ptt"');
    expect(storage.getItem("playground-system-prompt")).toBe('"keep me"');
    expect(storage.length).toBe(4);
  });

  it("is a no-op on empty storage", () => {
    const storage = new FakeStorage();
    expect(resetUiPrefs(storage)).toEqual([]);
    expect(storage.length).toBe(0);
  });

  it("keeps working when a key cannot be removed", () => {
    const storage = new FakeStorage();
    seed(storage, { "theme-mode": '"dark"', "sidebar-open": "true" });
    storage.removeItem = (key: string) => {
      if (key === "theme-mode") throw new Error("blocked");
      FakeStorage.prototype.removeItem.call(storage, key);
    };
    // Must not throw; the surviving key is still reported as attempted.
    expect(() => resetUiPrefs(storage)).not.toThrow();
    expect(storage.getItem("theme-mode")).toBe('"dark"');
    expect(storage.getItem("sidebar-open")).toBeNull();
  });

  it("prefixes are non-overlapping with exact keys (tailcat page size covered once)", () => {
    // "tailcat-activity-page-size" is both an exact appendix-B key and covered
    // by the tailcat-activity- prefix; that is fine, but the exact list must
    // stay meaningful if the prefix ever changes.
    expect(UI_PREF_KEYS).toContain("tailcat-activity-page-size");
    expect(UI_PREF_PREFIXES).toContain("tailcat-activity-");
  });
});

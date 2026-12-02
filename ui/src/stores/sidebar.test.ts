import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import type { Model } from "../lib/types";

class FakeStorage {
	data = new Map<string, string>();
	getItem(key: string): string | null {
		return this.data.get(key) ?? null;
	}
	setItem(key: string, value: string): void {
		this.data.set(key, value);
	}
	removeItem(key: string): void {
		this.data.delete(key);
	}
	has(key: string): boolean {
		return this.data.has(key);
	}
}

function model(overrides: Partial<Model> = {}): Model {
	return {
		id: "m1",
		state: "stopped",
		name: "",
		description: "",
		unlisted: false,
		peerID: "",
		...overrides,
	};
}

// Fresh module per test: the recent-models store holds module state and
// localStorage persistence needs the stubbed storage in place at import time.
// persistentStore (like the app code) uses the bare global localStorage, which
// in a browser is window.localStorage.
let sidebar: typeof import("./sidebar");
let storage: FakeStorage;

beforeEach(async () => {
	vi.resetModules();
	storage = new FakeStorage();
	const localStorageStub = {
		getItem: (key: string) => storage.getItem(key),
		setItem: (key: string, value: string) => storage.setItem(key, value),
		removeItem: (key: string) => storage.removeItem(key),
	};
	// persistentStore guards on `window` and reads the bare global
	// localStorage (the same binding window.localStorage resolves to in a
	// browser), so both globals need the stub.
	vi.stubGlobal("window", { localStorage: localStorageStub });
	vi.stubGlobal("localStorage", localStorageStub);
	sidebar = await import("./sidebar");
});

describe("recentModels", () => {
	it("is empty by default and persists under sidebar-recent-models", () => {
		expect(get(sidebar.recentModels)).toEqual([]);
		expect(storage.has("sidebar-recent-models")).toBe(true);
	});

	it("pushRecentModel dedupes and orders most recent first", () => {
		sidebar.pushRecentModel("a");
		sidebar.pushRecentModel("b");
		sidebar.pushRecentModel("c");
		sidebar.pushRecentModel("a");
		expect(get(sidebar.recentModels)).toEqual(["a", "c", "b"]);
	});

	it("caps the list at 5 entries", () => {
		for (const id of ["1", "2", "3", "4", "5", "6", "7"]) sidebar.pushRecentModel(id);
		expect(get(sidebar.recentModels)).toEqual(["7", "6", "5", "4", "3"]);
	});

	it("ignores empty ids", () => {
		sidebar.pushRecentModel("");
		expect(get(sidebar.recentModels)).toEqual([]);
	});

	it("restores from a previously persisted value", async () => {
		storage.setItem("sidebar-recent-models", JSON.stringify(["qwen", "bge"]));
		vi.resetModules();
		const fresh = await import("./sidebar");
		expect(get(fresh.recentModels)).toEqual(["qwen", "bge"]);
	});
});

describe("removeDeprecatedSidebarKeys", () => {
	it("removes the old model-tree keys from localStorage", () => {
		storage.setItem("models-menu-open", "true");
		storage.setItem("peers-menu-open", "true");
		storage.setItem("models-groups-collapsed", "{}");
		storage.setItem("sidebar-open", "true"); // kept

		sidebar.removeDeprecatedSidebarKeys();

		expect(storage.has("models-menu-open")).toBe(false);
		expect(storage.has("peers-menu-open")).toBe(false);
		expect(storage.has("models-groups-collapsed")).toBe(false);
		expect(storage.has("sidebar-open")).toBe(true);
	});

	it("does nothing when localStorage is unavailable (node tests, SSR)", async () => {
		vi.stubGlobal("localStorage", undefined);
		vi.resetModules();
		const fresh = await import("./sidebar");
		expect(() => fresh.removeDeprecatedSidebarKeys()).not.toThrow();
	});
});

describe("pinnedOrRecent", () => {
	it("lists pinned models first, in $models order", () => {
		const models = [model({ id: "b", pinned: true }), model({ id: "a", pinned: true }), model({ id: "c" })];
		expect(sidebar.pinnedOrRecent(models, []).map((m) => m.id)).toEqual(["b", "a"]);
	});

	it("tops up with recently visited models up to 5 entries", () => {
		const models = [
			model({ id: "p1", pinned: true }),
			model({ id: "r1" }),
			model({ id: "r2" }),
			model({ id: "r3" }),
			model({ id: "r4" }),
			model({ id: "r5" }),
		];
		const out = sidebar.pinnedOrRecent(models, ["r5", "r4", "r3", "r2", "r1"]);
		expect(out.map((m) => m.id)).toEqual(["p1", "r5", "r4", "r3", "r2"]);
	});

	it("skips recent ids without a current model and already-pinned ones", () => {
		const models = [model({ id: "p1", pinned: true }), model({ id: "live" })];
		const out = sidebar.pinnedOrRecent(models, ["p1", "gone", "live"]);
		expect(out.map((m) => m.id)).toEqual(["p1", "live"]);
	});

	it("omits everything when there are no pins and no recents", () => {
		expect(sidebar.pinnedOrRecent([model({ id: "x" })], [])).toEqual([]);
	});
});

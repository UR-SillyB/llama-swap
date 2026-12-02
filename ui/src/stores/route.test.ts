import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";

const mocks = vi.hoisted(() => ({
	push: vi.fn(),
}));

vi.mock("svelte-spa-router", () => ({
	push: mocks.push,
}));

// Minimal window stand-in: popstate listener capture + history.back spy. The
// recent-models store this module feeds uses the bare global localStorage,
// stubbed separately so persistence errors do not spam the output.
class FakeWindow {
	handlers = new Map<string, Set<(...args: unknown[]) => void>>();
	history = { back: vi.fn() };

	addEventListener(type: string, handler: (...args: unknown[]) => void): void {
		if (!this.handlers.has(type)) this.handlers.set(type, new Set());
		this.handlers.get(type)!.add(handler);
	}

	removeEventListener(type: string, handler: (...args: unknown[]) => void): void {
		this.handlers.get(type)?.delete(handler);
	}

	pop(): void {
		for (const handler of this.handlers.get("popstate") ?? []) handler();
	}
}

// Fresh module per test: the route history is module state by design.
let route: typeof import("./route");
let sidebar: typeof import("./sidebar");
let fakeWindow: FakeWindow;

beforeEach(async () => {
	vi.resetModules();
	vi.clearAllMocks();
	fakeWindow = new FakeWindow();
	vi.stubGlobal("window", fakeWindow);
	vi.stubGlobal("localStorage", {
		getItem: () => null,
		setItem: () => {},
		removeItem: () => {},
	});
	route = await import("./route");
	sidebar = await import("./sidebar");
	route.setupRouteHistory();
});

describe("noteRouteLoaded", () => {
	it("updates currentRoute and records app-internal navigations", () => {
		route.noteRouteLoaded("/models", "");
		route.noteRouteLoaded("/models/qwen", "");
		// currentRoute keeps its existing meaning: the location path.
		expect(get(route.currentRoute)).toBe("/models/qwen");
		expect(get(route.routeHistory).map((entry) => entry.path)).toEqual(["/models", "/models/qwen"]);
	});

	it("reports fresh navigations so the caller can scroll to top", () => {
		route.noteRouteLoaded("/activity", "");
		const info = route.noteRouteLoaded("/models", "");
		expect(info).toEqual({ historyTraversal: false, newPath: true });
	});

	it("treats query-only changes on the same path as no scroll target", () => {
		route.noteRouteLoaded("/activity", "");
		const info = route.noteRouteLoaded("/activity", "model=qwen");
		expect(info.newPath).toBe(false);
	});

	it("does not duplicate the entry when a replace lands on the same location", () => {
		route.noteRouteLoaded("/activity", "model=a");
		route.noteRouteLoaded("/activity", "model=a");
		expect(get(route.routeHistory).length).toBe(1);
	});

	it("keeps at most 20 entries", () => {
		for (let i = 0; i < 25; i++) {
			route.noteRouteLoaded(`/page-${i}`, "");
		}
		const entries = get(route.routeHistory);
		expect(entries.length).toBe(20);
		expect(entries[entries.length - 1].path).toBe("/page-24");
		expect(entries[0].path).toBe("/page-5");
	});
});

describe("back/forward traversals", () => {
	it("marks a load following popstate as a traversal and does not append it", () => {
		route.noteRouteLoaded("/models", "");
		route.noteRouteLoaded("/models/qwen", "");

		fakeWindow.pop(); // browser back fires popstate before hashchange
		const info = route.noteRouteLoaded("/models", "");
		expect(info.historyTraversal).toBe(true);
		expect(get(route.routeHistory).map((entry) => entry.path)).toEqual(["/models"]);
	});

	it("replaces the leaving entry so consecutive backs keep working", () => {
		route.noteRouteLoaded("/a", "");
		route.noteRouteLoaded("/b", "");
		route.noteRouteLoaded("/c", "");

		fakeWindow.pop();
		route.noteRouteLoaded("/b", "");
		fakeWindow.pop();
		route.noteRouteLoaded("/a", "");

		expect(get(route.routeHistory).map((entry) => entry.path)).toEqual(["/a"]);
		expect(route.canGoBack()).toBe(false);
	});

	it("clears the traversal flag after one load", () => {
		fakeWindow.pop();
		route.noteRouteLoaded("/a", "");
		const next = route.noteRouteLoaded("/b", "");
		expect(next.historyTraversal).toBe(false);
		expect(next.newPath).toBe(true);
	});
});

describe("canGoBack/goBack", () => {
	it("is false with a single entry (fresh link or reload)", () => {
		route.noteRouteLoaded("/models/qwen", "");
		expect(route.canGoBack()).toBe(false);
	});

	it("is true once a different in-app route sits behind the current one", () => {
		route.noteRouteLoaded("/models", "");
		route.noteRouteLoaded("/models/qwen", "");
		expect(route.canGoBack()).toBe(true);
	});

	it("uses history.back() when an in-app route sits behind us", () => {
		route.noteRouteLoaded("/models", "");
		route.noteRouteLoaded("/models/qwen", "");

		route.goBack("/models");
		expect(fakeWindow.history.back).toHaveBeenCalled();
		expect(mocks.push).not.toHaveBeenCalled();
	});

	it("pushes the fallback when there is nothing behind us", () => {
		route.noteRouteLoaded("/models/qwen", "");
		route.goBack("/models");
		expect(fakeWindow.history.back).not.toHaveBeenCalled();
		expect(mocks.push).toHaveBeenCalledWith("/models");
	});
});

describe("scroll memory", () => {
	it("remembers and consumes a scroll offset once", () => {
		route.rememberScroll("/activity", 320);
		expect(route.takeScroll("/activity")).toBe(320);
		// One-shot: the next back re-records from the live scroll listener.
		expect(route.takeScroll("/activity")).toBeUndefined();
	});

	it("overwrites per path and evicts least-recently-used entries", () => {
		route.rememberScroll("/a", 1);
		route.rememberScroll("/a", 2);
		for (let i = 0; i < 60; i++) route.rememberScroll(`/p${i}`, i);
		route.rememberScroll("/a", 3);
		expect(route.takeScroll("/a")).toBe(3);
	});
});

describe("recordModelVisit", () => {
	it("feeds the sidebar recent-models store, most recent first", () => {
		route.recordModelVisit("qwen");
		route.recordModelVisit("bge");
		route.recordModelVisit("qwen");
		expect(get(sidebar.recentModels)).toEqual(["qwen", "bge"]);
	});
});

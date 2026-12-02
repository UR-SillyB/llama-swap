import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import type { Writable } from "svelte/store";

// The router module is replaced wholesale so setQuery's navigation calls can
// be asserted without touching a real hash.
const mocks = vi.hoisted(() => ({
	push: vi.fn(),
	replace: vi.fn(),
}));

let querystring: Writable<string | undefined>;
let location: Writable<string>;

vi.mock("svelte-spa-router", async () => {
	const { writable } = await import("svelte/store");
	querystring = writable<string | undefined>("");
	location = writable("/");
	return {
		push: mocks.push,
		replace: mocks.replace,
		querystring,
		location,
	};
});

const { mergeQuery, readQuery, readQueryValue, routeQuery, setQuery } = await import("./urlState");

describe("mergeQuery", () => {
	it("sets new keys and overwrites existing ones", () => {
		expect(mergeQuery("tab=chat", { model: "qwen" }).toString()).toBe("tab=chat&model=qwen");
		expect(mergeQuery("tab=chat&model=qwen", { model: "bge" }).toString()).toBe("tab=chat&model=bge");
	});

	it("deletes keys patched with null and keeps everything else", () => {
		expect(mergeQuery("tab=chat&model=qwen", { model: null }).toString()).toBe("tab=chat");
		expect(mergeQuery("", { model: null }).toString()).toBe("");
	});

	it("parses the incoming querystring instead of appending raw text", () => {
		expect(mergeQuery("a=1&a=2&b=3", { b: null }).toString()).toBe("a=1&a=2");
	});

	it("encodes values like the URLSearchParams it returns", () => {
		expect(mergeQuery("", { q: "a b&c" }).toString()).toBe("q=a+b%26c");
	});
});

describe("readQuery/readQueryValue/routeQuery", () => {
	it("reads the current querystring through the router store", () => {
		querystring.set("model=qwen&status=error");
		expect(readQueryValue("model")).toBe("qwen");
		expect(readQueryValue("missing")).toBeNull();
		expect(readQuery().get("status")).toBe("error");
	});

	it("exposes an empty URLSearchParams when there is no querystring", () => {
		querystring.set(undefined);
		expect(readQuery().size).toBe(0);
	});

	it("routeQuery updates reactively with the router", () => {
		querystring.set("tab=local");
		expect(get(routeQuery).get("tab")).toBe("local");
		querystring.set("tab=peers");
		expect(get(routeQuery).get("tab")).toBe("peers");
	});
});

describe("setQuery", () => {
	beforeEach(() => {
		mocks.push.mockClear();
		mocks.replace.mockClear();
		querystring.set("");
		location.set("/models");
	});

	it("replaces the entry by default, keeping the path and other params", () => {
		querystring.set("tab=local");
		location.set("/models");
		setQuery({ q: "qwen" });
		expect(mocks.replace).toHaveBeenCalledWith("/models?tab=local&q=qwen");
		expect(mocks.push).not.toHaveBeenCalled();
	});

	it("pushes when replace is explicitly false", () => {
		querystring.set("");
		setQuery({ tab: "peers" }, { replace: false });
		expect(mocks.push).toHaveBeenCalledWith("/models?tab=peers");
	});

	it("is a no-op when the patch changes nothing", () => {
		querystring.set("tab=local");
		setQuery({ tab: "local" });
		expect(mocks.replace).not.toHaveBeenCalled();
		expect(mocks.push).not.toHaveBeenCalled();
	});

	it("deletes keys with null and navigates to the bare path when the query empties", () => {
		querystring.set("tab=local");
		setQuery({ tab: null });
		expect(mocks.replace).toHaveBeenCalledWith("/models");
	});

	it("keeps unrelated params when deleting", () => {
		querystring.set("tab=local&q=qwen");
		setQuery({ q: null });
		expect(mocks.replace).toHaveBeenCalledWith("/models?tab=local");
	});
});

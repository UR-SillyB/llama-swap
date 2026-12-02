import { afterEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { models, tailcatStatus, uiConfig } from "../stores/api";
import type { UIConfig } from "./types";

import {
	createOnceLoader,
	findRoute,
	isInternal,
	parentOf,
	prefetchKeepAlive,
	routeTitleFor,
	routeVisibility,
	routes,
	visibleRoutes,
} from "./routes";

afterEach(() => {
	models.set([]);
	tailcatStatus.set({ enabled: false, address: "", models: [] });
	vi.restoreAllMocks();
});

describe("route registry", () => {
	it("has unique paths", () => {
		const seen = new Set<string>();
		for (const route of routes) {
			expect(seen.has(route.path), `duplicate path ${route.path}`).toBe(false);
			seen.add(route.path);
		}
	});

	it("registers the 5.1 table entries in order", () => {
		const tablePaths = [
			"/",
			"/activity",
			"/models",
			"/models/:id",
			"/playground",
			"/tailcat",
			"/logs",
			"/performance",
			"/hardware",
			"/help",
			"/settings",
			"*",
		];
		// The dev-only kit route is registered before the "*" catch-all (the
		// router is first-match-wins, so "*" must stay last).
		const paths = routes.map((route) => route.path).filter((path) => path !== "/dev/kit");
		expect(paths).toEqual(tablePaths);
		const kit = findRoute("/dev/kit");
		if (kit) {
			const allPaths = routes.map((route) => route.path);
			expect(kit.title).toBe("组件库");
			expect(kit.group).toBe("hidden");
			expect(kit.load).toBeDefined();
			expect(allPaths.indexOf("/dev/kit")).toBe(allPaths.length - 2);
			expect(allPaths[allPaths.length - 1]).toBe("*");
		}
	});

	it("marks / as a hidden alias of 请求活动 like /activity", () => {
		const home = findRoute("/")!;
		const activity = findRoute("/activity")!;
		expect(home.group).toBe("hidden");
		expect(home.title).toBe(activity.title);
		expect(home.icon).toBeUndefined();
		// Alias: both load the activity page chunk.
		expect(home.load).toBeDefined();
		expect(activity.load).toBeDefined();
	});

	it("gives every navigable (non-hidden) entry an icon and a layout", () => {
		for (const route of routes) {
			if (route.group === "hidden") continue;
			expect(route.icon, `${route.path} needs an icon`).toBeDefined();
			expect(route.layout, `${route.path} needs a layout`).toBeDefined();
		}
	});

	it("resolves parents to registry entries", () => {
		expect(parentOf("/models/:id")).toBe("/models");
		expect(findRoute(parentOf("/models/:id")!)).toBeDefined();
		expect(parentOf("/models")).toBeUndefined();
	});

	it("flags the keep-alive pages and leaves them without a load (App mounts them)", () => {
		expect(findRoute("/playground")?.keepAlive).toBe(true);
		expect(findRoute("/help")?.keepAlive).toBe(true);
		expect(findRoute("/playground")?.load).toBeUndefined();
		expect(findRoute("/help")?.load).toBeUndefined();
		for (const route of routes) {
			if (route.keepAlive) continue;
			if (route.path === "*") continue; // NotFound is rendered directly
			expect(route.load, `${route.path} should lazy-load`).toBeDefined();
		}
	});
});

describe("visibleRoutes", () => {
	it("hides conditional routes by default; help starts enabled", () => {
		const paths = get(visibleRoutes).map((route) => route.path);
		expect(paths).toContain("/activity");
		expect(paths).toContain("/models");
		expect(paths).toContain("/help");
		expect(paths).not.toContain("/tailcat");
		expect(paths).not.toContain("/performance");
		expect(paths).not.toContain("/models/:id");
	});

	it("reacts to tailcatStatus and helpAgentEnabled", () => {
		tailcatStatus.set({ enabled: true, address: "100.64.0.1", models: [] });
		expect(get(visibleRoutes).map((r) => r.path)).toContain("/tailcat");
		expect(get(routeVisibility).get("/tailcat")).toBe(true);

		tailcatStatus.set({ enabled: false, address: "", models: [] });
		expect(get(routeVisibility).get("/tailcat")).toBe(false);

		const defaultConfig = (): UIConfig => ({ activity: { session_id: [] } });
		uiConfig.set({ ...defaultConfig(), helpagent: { disable: true } });
		expect(get(visibleRoutes).map((r) => r.path)).not.toContain("/help");
		uiConfig.set(defaultConfig()); // back to the default (enabled) state
		expect(get(visibleRoutes).map((r) => r.path)).toContain("/help");
	});

	it("keeps hidden-group entries out of the sidebar/palette list", () => {
		const paths = get(visibleRoutes).map((route) => route.path);
		expect(paths).not.toContain("/");
		expect(paths).not.toContain("*");
		expect(paths).not.toContain("/dev/kit");
	});
});

describe("routeTitleFor", () => {
	it("returns registry titles for concrete locations", () => {
		expect(routeTitleFor("/activity")).toBe("请求活动");
		expect(routeTitleFor("/")).toBe("请求活动");
		expect(routeTitleFor("/playground")).toBe("在线测试");
		expect(routeTitleFor("/settings")).toBe("设置");
	});

	it("resolves model detail to the model name, falling back to the id", () => {
		expect(routeTitleFor("/models/qwen3-8b")).toBe("qwen3-8b");
		expect(routeTitleFor("/models/qwen3-8b", "Qwen3 8B Instruct")).toBe("Qwen3 8B Instruct");
		expect(routeTitleFor("/models/")).toBe("模型");
	});

	it("falls back to the 404 title for unknown locations", () => {
		expect(routeTitleFor("/xyz")).toBe("页面不存在");
	});
});

describe("isInternal", () => {
	it("accepts router-style and hash-style hrefs", () => {
		expect(isInternal("/models")).toBe(true);
		expect(isInternal("#/models")).toBe(true);
		expect(isInternal("/models?tab=logs")).toBe(true);
	});

	it("rejects external URLs and other schemes", () => {
		expect(isInternal("https://github.com")).toBe(false);
		expect(isInternal("http://localhost:8080/api")).toBe(false);
		expect(isInternal("mailto:a@b.c")).toBe(false);
		expect(isInternal("")).toBe(false);
	});
});

// vi.mock factories may not reference top-level variables, so the once-loader
// behavior is tested through the exported createOnceLoader helper.
describe("createOnceLoader", () => {
	it("runs the load at most once across repeated calls", async () => {
		let calls = 0;
		const load = vi.fn(async () => {
			calls++;
			return { value: calls };
		});
		const once = createOnceLoader(load);
		const first = await once();
		const second = await once();
		await once();
		expect(second).toBe(first);
		expect(calls).toBe(1);
	});

	it("shares one in-flight promise between concurrent callers", async () => {
		let release!: (value: { n: number }) => void;
		const load = vi.fn(
			() =>
				new Promise<{ n: number }>((resolve) => {
					release = resolve;
				}),
		);
		const once = createOnceLoader(load);
		const a = once();
		const b = once();
		release({ n: 1 });
		expect(await b).toBe(await a);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it("retries after a failure instead of caching the rejection", async () => {
		let calls = 0;
		const once = createOnceLoader(async () => {
			calls++;
			if (calls === 1) throw new Error("network down");
			return { ok: true };
		});
		await expect(once()).rejects.toThrow("network down");
		await expect(once()).resolves.toEqual({ ok: true });
		expect(calls).toBe(2);
	});
});

describe("prefetchKeepAlive", () => {
	it("resolves with the playground module (single-flight shared loader)", async () => {
		const mod = await prefetchKeepAlive("playground");
		expect(mod.default).toBeDefined();
	});
});

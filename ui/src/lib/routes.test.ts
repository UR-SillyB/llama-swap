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

const defaultConfig = (): UIConfig => ({ activity: { session_id: [] } });

afterEach(() => {
	models.set([]);
	tailcatStatus.set({ enabled: false, address: "", models: [] });
	uiConfig.set(defaultConfig());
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

	it("registers the unified layout table in order", () => {
		const tablePaths = [
			"/",
			"/overview",
			"/models",
			"/models/:id",
			"/monitor",
			"/performance",
			"/hardware",
			"/activity",
			"/logs",
			"/developer",
			"/tailcat",
			"/settings",
			"/playground",
			"/help",
			"*",
		];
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

	it("makes 运行总览 the canonical home and keeps /overview as an alias", () => {
		const home = findRoute("/")!;
		const alias = findRoute("/overview")!;
		expect(home.title).toBe("运行总览");
		expect(home.group).toBe("overview");
		expect(alias.title).toBe(home.title);
		expect(alias.group).toBe("hidden");
		expect(home.load).toBeDefined();
		expect(alias.load).toBeDefined();
	});

	it("keeps hidden compatibility aliases for moved pages", () => {
		for (const path of ["/overview", "/performance", "/hardware", "/tailcat", "/models/:id", "/help"]) {
			expect(findRoute(path)!.group, `${path} should be hidden`).toBe("hidden");
		}
		expect(findRoute("/performance")!.load).toBeDefined();
		expect(findRoute("/hardware")!.load).toBeDefined();
		expect(findRoute("/tailcat")!.load).toBeDefined();
	});

	it("gives every navigable ops entry an icon and a layout", () => {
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

	it("flags only the playground as keep-alive", () => {
		expect(findRoute("/playground")?.keepAlive).toBe(true);
		expect(findRoute("/playground")?.load).toBeUndefined();
		expect(findRoute("/help")?.keepAlive).toBeFalsy();
		expect(findRoute("/help")?.load).toBeDefined();
		for (const route of routes) {
			if (route.keepAlive) continue;
			if (route.path === "*") continue;
			expect(route.load, `${route.path} should lazy-load`).toBeDefined();
		}
	});

	it("uses the new console group names", () => {
		expect(routes.filter((route) => route.group === "overview").map((route) => route.path)).toEqual(["/"]);
		expect(routes.filter((route) => route.group === "core").map((route) => route.path)).toEqual([
			"/models",
			"/monitor",
		]);
		expect(routes.filter((route) => route.group === "observability").map((route) => route.path)).toEqual([
			"/activity",
			"/logs",
		]);
		expect(routes.filter((route) => route.group === "development").map((route) => route.path)).toEqual([
			"/developer",
		]);
		expect(routes.filter((route) => route.group === "footer").map((route) => route.path)).toEqual([
			"/settings",
		]);
	});
});

describe("visibleRoutes", () => {
	it("shows the seven console entries and hides spaces, aliases and details", () => {
		const paths = get(visibleRoutes).map((route) => route.path);
		expect(paths).toEqual([
			"/",
			"/models",
			"/monitor",
			"/activity",
			"/logs",
			"/developer",
			"/settings",
		]);
		for (const hidden of ["/overview", "/performance", "/hardware", "/tailcat", "/models/:id", "/playground", "/help", "/dev/kit", "*"]) {
			expect(paths).not.toContain(hidden);
		}
	});

	it("reacts to helpAgentEnabled for the hidden legacy help route", () => {
		expect(get(routeVisibility).get("/help")).toBe(true);
		uiConfig.set({ ...defaultConfig(), helpagent: { disable: true } });
		expect(get(routeVisibility).get("/help")).toBe(false);
		uiConfig.set(defaultConfig());
		expect(get(routeVisibility).get("/help")).toBe(true);
	});
});

describe("routeTitleFor", () => {
	it("returns registry titles for concrete locations", () => {
		expect(routeTitleFor("/")).toBe("运行总览");
		expect(routeTitleFor("/overview")).toBe("运行总览");
		expect(routeTitleFor("/models")).toBe("模型调度");
		expect(routeTitleFor("/monitor")).toBe("算力与监控");
		expect(routeTitleFor("/activity")).toBe("请求与诊断");
		expect(routeTitleFor("/logs")).toBe("运行日志");
		expect(routeTitleFor("/developer")).toBe("接入与调试");
		expect(routeTitleFor("/settings")).toBe("系统设置");
		expect(routeTitleFor("/playground")).toBe("对话与语音");
		expect(routeTitleFor("/help")).toBe("文档问答助手");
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
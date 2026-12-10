<script lang="ts">
	import { link } from "svelte-spa-router";
	import { PanelLeftClose, PanelLeftOpen } from "@lucide/svelte";
	import type { Model } from "$lib/types.js";
	import { visibleRoutes, type RouteMeta } from "$lib/routes.js";
	import { cn } from "$lib/utils.js";
	import MiddleTruncate from "./MiddleTruncate.svelte";
	import { StateDot } from "./kit/index.js";
	import { currentRoute } from "../stores/route.js";
	import { models, versionInfo } from "../stores/api.js";
	import { showUnlistedModels } from "../stores/modelDisplay.js";
	import { pinnedOrRecent, recentModels, sidebarOpen } from "../stores/sidebar.js";

	interface Props {
		/** Mobile slide-over drawer state; App.svelte owns it via the topbar. */
		mobileOpen?: boolean;
	}

	let { mobileOpen = $bindable(false) }: Props = $props();

	let routes = $derived($visibleRoutes);
	let overviewRoutes = $derived(routes.filter((route) => route.group === "overview"));
	let coreRoutes = $derived(routes.filter((route) => route.group === "core"));
	let observabilityRoutes = $derived(routes.filter((route) => route.group === "observability"));
	let developmentRoutes = $derived(routes.filter((route) => route.group === "development"));
	let footerRoutes = $derived(routes.filter((route) => route.group === "footer"));

	let localModels = $derived(
		$models.filter((model) => !model.peerID && ($showUnlistedModels || !model.unlisted)),
	);
	let readyLocalCount = $derived(localModels.filter((model) => model.state === "ready").length);

	// Compact pinned/recent shortcuts stay limited to three.
	let pinnedRecentModels = $derived(pinnedOrRecent($models, $recentModels, 3));

	let canonicalRoute = $derived.by(() => {
		const path = $currentRoute;
		if (path === "/overview") return "/";
		if (path === "/performance" || path === "/hardware") return "/monitor";
		if (path === "/tailcat") return "/developer";
		return path;
	});

	function isActive(path: string): boolean {
		const current = canonicalRoute;
		if (path === "/") return current === "/";
		if (path === "/models") return current === path || current.startsWith(`${path}/`);
		return current === path;
	}

	let version = $derived.by(() => {
		const v = $versionInfo.version;
		return v && v !== "unknown" ? v : "";
	});

	// The mobile drawer closes automatically when navigation changes the page.
	let previousRoute = $currentRoute;
	$effect(() => {
		const route = $currentRoute;
		if (route !== previousRoute) {
			previousRoute = route;
			if (mobileOpen) mobileOpen = false;
		}
	});

	// Escape closes the mobile drawer too.
	$effect(() => {
		if (!mobileOpen) return;
		const handleKeydown = (event: KeyboardEvent) => {
			if (event.key === "Escape") mobileOpen = false;
		};
		window.addEventListener("keydown", handleKeydown);
		return () => window.removeEventListener("keydown", handleKeydown);
	});

	const itemClass =
		"focus-visible:ring-ring/50 flex items-center rounded-lg text-[13.5px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2";
	const activeItemClass = "bg-primary/10 text-primary font-semibold";
	const idleItemClass = "text-muted-foreground hover:bg-accent hover:text-foreground";
	const sectionLabelClass = "text-subtle-foreground mb-1 px-2.5 text-[11px] font-semibold tracking-wider";
</script>

{#snippet navItem(route: RouteMeta, collapsed: boolean)}
	{@const Icon = route.icon}
	{@const active = isActive(route.path)}
	<a
		href={route.path}
		use:link
		title={collapsed ? route.title : undefined}
		aria-current={active ? "page" : undefined}
		class={cn(itemClass, collapsed ? "justify-center px-0 py-2" : "gap-2.5 px-2.5 py-2", active ? activeItemClass : idleItemClass)}
	>
		{#if Icon}
			<Icon class="size-[18px] shrink-0" aria-hidden="true" />
		{/if}
		{#if !collapsed}
			<span class="min-w-0 flex-1 truncate">{route.title}</span>
			{#if route.path === "/models"}
				<span
					class="bg-surface-sunken text-muted-foreground shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
				>
					{readyLocalCount}/{localModels.length}
				</span>
			{/if}
		{/if}
	</a>
{/snippet}

{#snippet pinnedModelRow(model: Model)}
	{@const href = `/models/${encodeURIComponent(model.id)}`}
	{@const active = $currentRoute === href}
	<a
		href={href}
		use:link
		title={model.id}
		aria-current={active ? "page" : undefined}
		class={cn(itemClass, "gap-2.5 px-2.5 py-1.5", active ? activeItemClass : idleItemClass)}
	>
		<StateDot tone={model.state === "ready" ? "success" : "neutral"} />
		<MiddleTruncate text={model.id} class="min-w-0 flex-1" />
	</a>
{/snippet}

{#snippet navGroup(group: RouteMeta[], label: string, collapsed: boolean)}
	{#if group.length > 0}
		<div>
			{#if !collapsed}
				<div class={sectionLabelClass}>{label}</div>
			{/if}
			<div class="space-y-0.5">
				{#each group as route (route.path)}
					{@render navItem(route, collapsed)}
				{/each}
			</div>
		</div>
	{/if}
{/snippet}

{#snippet sidebarBody(collapsed: boolean, showCollapseToggle: boolean)}
	<div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-3">
		{@render navGroup(overviewRoutes, "总览", collapsed)}
		{@render navGroup(coreRoutes, "核心调度", collapsed)}
		{@render navGroup(observabilityRoutes, "可观测性", collapsed)}
		{@render navGroup(developmentRoutes, "开发与接入", collapsed)}
		{#if !collapsed && pinnedRecentModels.length > 0}
			<div>
				<div class={sectionLabelClass}>最近模型</div>
				<div class="space-y-0.5">
					{#each pinnedRecentModels as model (model.id)}
						{@render pinnedModelRow(model)}
					{/each}
				</div>
			</div>
		{/if}
	</div>

	<footer class="border-border border-t p-2.5">
		<div class="space-y-0.5">
			{#each footerRoutes as route (route.path)}
				{@render navItem(route, collapsed)}
			{/each}
		</div>
		{#if collapsed}
			<button
				type="button"
				aria-label="展开侧边栏"
				title="展开侧边栏"
				onclick={() => sidebarOpen.set(true)}
				class="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 mx-auto mt-1.5 inline-flex size-8 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2"
			>
				<PanelLeftOpen class="size-4" aria-hidden="true" />
			</button>
		{:else if showCollapseToggle}
			<div class="mt-1.5 flex items-center justify-between gap-2 px-1">
				{#if version}
					<a
						href="/settings?section=about"
						use:link
						class="text-subtle-foreground hover:text-foreground focus-visible:ring-ring/50 rounded px-1 py-0.5 text-[11px] tabular-nums outline-none transition-colors focus-visible:ring-2"
						title="关于 llama-swap"
					>
						版本 {version}
					</a>
				{:else}
					<span></span>
				{/if}
				<button
					type="button"
					aria-label="收起侧边栏"
					title="收起侧边栏"
					onclick={() => sidebarOpen.set(false)}
					class="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 inline-flex size-7 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2"
				>
					<PanelLeftClose class="size-4" aria-hidden="true" />
				</button>
			</div>
		{/if}
	</footer>
{/snippet}

<!-- Desktop: native flex column beside the page; width animates on collapse. -->
<aside
	class={cn(
		"bg-card border-border hidden shrink-0 flex-col border-r md:flex",
		"transition-[width] duration-150 ease-out",
		$sidebarOpen ? "w-[216px]" : "w-[62px]",
	)}
>
	{@render sidebarBody(!$sidebarOpen, true)}
</aside>

<!-- Mobile: slide-over drawer over a dimmed backdrop. -->
{#if mobileOpen}
	<div class="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="运维控制台导航">
		<button
			type="button"
			aria-label="关闭导航菜单"
			class="absolute inset-0 cursor-default bg-foreground/40"
			onclick={() => (mobileOpen = false)}
		></button>
		<aside class="bg-card border-border absolute inset-y-0 left-0 flex w-[240px] flex-col border-r shadow-xl">
			{@render sidebarBody(false, false)}
		</aside>
	</div>
{/if}
<script lang="ts">
	import { ArrowUpRight } from "@lucide/svelte";
	import { link } from "svelte-spa-router";
	import type { Model } from "$lib/types.js";
	import { visibleApps, type ExternalApp } from "$lib/apps.js";
	import { modelStatus } from "$lib/status.js";
	import { prefetchKeepAlive, visibleRoutes, type RouteMeta } from "$lib/routes.js";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import MiddleTruncate from "./MiddleTruncate.svelte";
	import { StateDot } from "./kit/index.js";
	import { appTitle } from "../stores/theme";
	import { currentRoute } from "../stores/route";
	import { playgroundActivity, docsAgentStreaming } from "../stores/playgroundActivity";
	import { models, versionInfo } from "../stores/api";
	import { showUnlistedModels } from "../stores/modelDisplay";
	import { pinnedOrRecent, recentModels } from "../stores/sidebar";

	// The old sidebar kept its own store of menu open state per group; the new
	// one derives everything from the route registry (5.1).
	let workspaceRoutes = $derived($visibleRoutes.filter((route) => route.group === "workspace"));
	let opsRoutes = $derived($visibleRoutes.filter((route) => route.group === "ops"));
	let footerRoutes = $derived($visibleRoutes.filter((route) => route.group === "footer"));

	// Sidebar counts cover the listed local models the Models page shows.
	let localModels = $derived(
		$models.filter((model) => !model.peerID && ($showUnlistedModels || !model.unlisted)),
	);
	let readyLocalCount = $derived(localModels.filter((model) => model.state === "ready").length);
	let peerCount = $derived(
		$models.filter((model) => model.peerID && ($showUnlistedModels || !model.unlisted)).length,
	);

	let pinnedRecentModels = $derived(pinnedOrRecent($models, $recentModels));

	function isActive(path: string, current: string): boolean {
		// "/" is an alias of 请求活动, so the home location highlights it too.
		if (current === "/") return path === "/activity";
		return current.startsWith(path);
	}

	/** Link target for a registry entry. */
	function hrefFor(route: RouteMeta): string {
		return route.path;
	}

	/** The sidebar footer version text; "unknown"/empty builds show nothing. */
	let version = $derived.by(() => {
		const v = $versionInfo.version;
		return v && v !== "unknown" ? v : "";
	});

	// On small viewports the sidebar is an overlay drawer; collapse it when
	// navigation changes the page so the page is not hidden behind it.
	const sidebarCtx = Sidebar.useSidebar();
	let previousRoute = "";
	$effect(() => {
		const route = $currentRoute;
		if (route !== previousRoute) {
			previousRoute = route;
			if (sidebarCtx.isMobile) sidebarCtx.setOpenMobile(false);
		}
	});
</script>

{#snippet navItem(route: RouteMeta)}
	{@const Icon = route.icon}
	{@const href = hrefFor(route)}
	{@const keepAlivePage = route.path === "/playground" ? "playground" : route.path === "/help" ? "help" : null}
	<Sidebar.MenuItem>
		<Sidebar.MenuButton
			isActive={isActive(route.path, $currentRoute)}
			tooltipContent={route.path === "/models" && peerCount > 0
				? `模型 · 另有 ${peerCount} 个节点模型`
				: route.title}
		>
			{#snippet child({ props })}
				<!-- Hovering 在线测试/帮助 is intent to visit: start the keep-alive
				     page's import early (once; see prefetchKeepAlive). -->
				<a
					href={href}
					use:link
					{...props}
					onpointerenter={keepAlivePage ? () => void prefetchKeepAlive(keepAlivePage) : undefined}
				>
					{#if Icon}
						<Icon class="size-[18px] shrink-0" aria-hidden="true" />
					{/if}
					<span
						class={($playgroundActivity && route.path === "/playground")
							|| ($docsAgentStreaming && route.path === "/help")
							? "activity-link"
							: ""}
					>
						{route.title}
					</span>
					{#if route.path === "/models"}
						<span
							class="text-sidebar-foreground/50 group-data-[collapsible=icon]:hidden ml-auto text-xs tabular-nums"
						>
							{readyLocalCount}/{localModels.length}
						</span>
						{/if}
					</a>
			{/snippet}
		</Sidebar.MenuButton>
	</Sidebar.MenuItem>
{/snippet}

<!-- An app served by an upstream (ui-redesign 12.10) is a full-page link out
     of the console, not a hash route, so it gets no router action. -->
{#snippet appItem(app: ExternalApp)}
	{@const Icon = app.icon}
	<Sidebar.MenuItem>
		<Sidebar.MenuButton tooltipContent={app.title}>
			{#snippet child({ props })}
				<a href={app.href} {...props} title={app.description}>
					<Icon class="size-[18px] shrink-0" aria-hidden="true" />
					<span>{app.title}</span>
					<ArrowUpRight
						class="text-subtle-foreground group-data-[collapsible=icon]:hidden ml-auto size-3.5"
						aria-hidden="true"
					/>
				</a>
			{/snippet}
		</Sidebar.MenuButton>
	</Sidebar.MenuItem>
{/snippet}

{#snippet pinnedModelRow(model: Model)}
	{@const status = modelStatus(model)}
	{@const href = `/models/${encodeURIComponent(model.id)}`}
	<Sidebar.MenuItem>
		<Sidebar.MenuButton isActive={$currentRoute === href} tooltipContent={model.id}>
			{#snippet child({ props })}
				<a {href} use:link {...props}>
					<StateDot tone={status.tone} />
					<MiddleTruncate text={model.id} class="flex-1" />
				</a>
			{/snippet}
		</Sidebar.MenuButton>
	</Sidebar.MenuItem>
{/snippet}

<!-- Sits below the global banner; see --banner-h in App.svelte. The mobile
     drawer drops to z-30 so the z-40 banner stays above it (3.8 layering). -->
<Sidebar.Root
	collapsible="icon"
	class="top-[var(--banner-h,0px)] h-[calc(100svh-var(--banner-h,0px))] max-md:z-30"
>
	<Sidebar.Header class="border-sidebar-border/60 border-b px-2 py-2.5">
		<div class="flex items-center gap-2.5 px-1">
			<img src="./favicon.svg" alt="" class="size-6 shrink-0" />
			<span
				class="group-data-[collapsible=icon]:hidden min-w-0 flex-1 truncate text-sm font-bold tracking-tight"
			>
				{$appTitle}
			</span>
		</div>
	</Sidebar.Header>

	<Sidebar.Content>
		<Sidebar.Group>
			<Sidebar.GroupLabel class="text-xs font-medium text-sidebar-foreground/45">工作台</Sidebar.GroupLabel>
			<Sidebar.GroupContent>
					<Sidebar.Menu class="gap-1">
						{#each workspaceRoutes as route (route.path)}
							{@render navItem(route)}
						{/each}
						{#each $visibleApps as app (app.id)}
							{@render appItem(app)}
						{/each}
					</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>

		<Sidebar.Group>
			<Sidebar.GroupLabel class="text-xs font-medium text-sidebar-foreground/45">运维</Sidebar.GroupLabel>
			<Sidebar.GroupContent>
				<Sidebar.Menu class="gap-1">
					{#each opsRoutes as route (route.path)}
						{@render navItem(route)}
					{/each}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>

		{#if pinnedRecentModels.length > 0}
			<Sidebar.Group>
				<Sidebar.GroupLabel class="text-xs font-medium text-sidebar-foreground/45">
					已固定模型
				</Sidebar.GroupLabel>
				<Sidebar.GroupContent>
					<Sidebar.Menu class="gap-1">
						{#each pinnedRecentModels as model (model.id)}
							{@render pinnedModelRow(model)}
						{/each}
					</Sidebar.Menu>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		{/if}
	</Sidebar.Content>

	<Sidebar.Footer>
		<Sidebar.Menu class="gap-1">
			{#each footerRoutes as route (route.path)}
				{@render navItem(route)}
			{/each}
		</Sidebar.Menu>
		{#if version}
			<a
				href="/settings?section=about"
				use:link
				class="text-sidebar-foreground/45 hover:text-sidebar-foreground focus-visible:ring-ring/50 group-data-[collapsible=icon]:hidden rounded-md px-3 py-1 text-xs tabular-nums outline-none focus-visible:ring-2"
				title="关于 llama-swap"
			>
				版本 {version}
			</a>
		{/if}
	</Sidebar.Footer>
	<Sidebar.Rail />
</Sidebar.Root>

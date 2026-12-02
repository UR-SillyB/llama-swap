<script lang="ts">
	import { link } from "svelte-spa-router";
	import { Check, ChevronDown, ChevronRight } from "@lucide/svelte";
	import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
	import { routeTitleFor } from "$lib/routes.js";
	import { models } from "../../stores/api";
	import { currentRoute } from "../../stores/route";
	import { playgroundTabs, selectedPlaygroundTab } from "../../stores/playground";

	interface Crumb {
		title: string;
		/** Absent for the current page - the last crumb is never a link. */
		href?: string;
	}

	let crumbs = $derived.by((): Crumb[] => {
		const path = $currentRoute;
		// Workbench tab strip: phones hide it, so the second crumb doubles as
		// the tab picker there (5.4 - keep today's behaviour).
		if (path === "/playground") {
			const tab = playgroundTabs.find((t) => t.id === $selectedPlaygroundTab);
			return [{ title: "在线测试", href: "/playground" }, { title: tab?.label ?? "" }];
		}
		if (path.startsWith("/models/")) {
			let id: string;
			try {
				id = decodeURIComponent(path.slice("/models/".length));
			} catch {
				id = path.slice("/models/".length);
			}
			const model = $models.find((m) => m.id === id);
			return [{ title: "模型", href: "/models" }, { title: model?.name || id || "模型" }];
		}
		return [{ title: routeTitleFor(path) }];
	});
</script>

<nav aria-label="面包屑" class="flex min-w-0 items-center gap-1 text-sm">
	<ol class="flex min-w-0 items-center gap-1">
		{#each crumbs as crumb, i (i)}
			{#if i > 0}
				<li class="text-muted-foreground/60 flex shrink-0" aria-hidden="true">
					<ChevronRight class="size-3.5" />
				</li>
			{/if}
			<li class="flex min-w-0 items-center">
				{#if crumb.href}
					<!-- Earlier segments link back up the parent chain. -->
					<a
						href={crumb.href}
						use:link
						class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 truncate rounded-sm px-0.5 py-0.5 focus-visible:outline-none focus-visible:ring-2"
					>
						{crumb.title}
					</a>
				{:else if i > 0 && $currentRoute === "/playground"}
					<!-- Phones: the playground tab strip is hidden, so this segment is
					     the tab picker (kept from the old App.svelte header). -->
					<DropdownMenu.Root>
						<DropdownMenu.Trigger
							class="focus-visible:ring-ring/50 -mx-1 flex min-w-0 items-center gap-1 rounded-md px-1 py-1 focus-visible:outline-none focus-visible:ring-2 sm:hidden"
							aria-label="切换测试标签页"
						>
							<span class="truncate text-sm font-semibold" aria-current="page">{crumb.title}</span>
							<ChevronDown class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="start" class="min-w-44">
							{#each playgroundTabs as tab (tab.id)}
								<DropdownMenu.Item
									class="gap-2 py-2 text-base"
									onSelect={() => selectedPlaygroundTab.set(tab.id)}
								>
									<Check class="size-4 {$selectedPlaygroundTab === tab.id ? '' : 'invisible'}" />
									{tab.label}
								</DropdownMenu.Item>
							{/each}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
					<span class="hidden truncate text-sm font-semibold sm:inline" aria-current="page">
						{crumb.title}
					</span>
				{:else}
					<span class="truncate text-sm font-semibold" aria-current="page">{crumb.title}</span>
				{/if}
			</li>
		{/each}
	</ol>
</nav>

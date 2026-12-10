<script lang="ts">
	import type { Component, Snippet } from "svelte";
	import { cn } from "$lib/utils.js";

	interface Props {
		title: string;
		description?: string;
		icon?: Component;
		/** Workbench pages: no description, own padding, tighter spacing. */
		compact?: boolean;
		class?: string;
		/** e.g. a back button, rendered above the title row. */
		leading?: Snippet;
		/** 12px muted row under the title. */
		meta?: Snippet;
		/** Right-aligned actions; wraps under the title below sm. */
		actions?: Snippet;
		/** Full-width row at the bottom edge, e.g. underline-style Tabs.List. */
		tabs?: Snippet;
	}

	let {
		title,
		description,
		icon: Icon,
		compact = false,
		class: className,
		leading,
		meta,
		actions,
		tabs,
	}: Props = $props();
</script>

<header class={cn("flex flex-col gap-4", compact && "px-4 pt-4 sm:px-6 sm:pt-5", className)}>
	{#if leading}
		<div class="flex w-full">
			{@render leading()}
		</div>
	{/if}

	<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
		<div class="flex min-w-0 items-start gap-3">
			{#if Icon}
				<div class="bg-primary/10 text-primary grid size-9 shrink-0 place-items-center rounded-xl">
					<Icon class="size-[18px]" aria-hidden="true" />
				</div>
			{/if}
			<div class="min-w-0">
				<!-- No id: keep-alive pages stay mounted, so an id would repeat. -->
				<h1 class="text-lg font-bold tracking-tight sm:text-xl">{title}</h1>
				{#if description && !compact}
					<p class="text-muted-foreground mt-1 text-[13px]">{description}</p>
				{/if}
				{#if meta}
					<div class="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-2 text-xs">
						{@render meta()}
					</div>
				{/if}
			</div>
		</div>
		{#if actions}
			<div class="flex flex-wrap items-center gap-2">
				{@render actions()}
			</div>
		{/if}
	</div>

	{#if tabs}
		<div class="w-full border-b border-border">
			{@render tabs()}
		</div>
	{/if}
</header>

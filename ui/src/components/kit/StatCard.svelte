<script lang="ts">
	import type { Component, Snippet } from "svelte";
	import { link } from "svelte-spa-router";
	import { cn } from "$lib/utils.js";
	import type { Tone } from "$lib/status";

	interface Props {
		label: string;
		value: string | Snippet;
		unit?: string;
		hint?: string | Snippet;
		/** Adds a 2px colour bar down the left edge. */
		tone?: Tone;
		icon?: Component;
		/**
		 * Whole card becomes a link when href is given, else a button on click.
		 * In-app paths ("/models") go through the router like every other
		 * internal link; other URLs render as plain anchors.
		 */
		href?: string;
		onclick?: () => void;
		class?: string;
	}

	let { label, value, unit, hint, tone, icon: Icon, href, onclick, class: className }: Props = $props();

	// Literal per-tone classes so Tailwind sees every variant.
	const toneBarClasses: Record<Tone, string> = {
		neutral: "before:bg-muted-foreground",
		brand: "before:bg-primary",
		success: "before:bg-success",
		warning: "before:bg-warning",
		destructive: "before:bg-destructive",
		info: "before:bg-info",
	};

	const cardClass = $derived(
		cn(
			"bg-card relative flex flex-col gap-1 overflow-hidden rounded-xl border p-4",
			tone && "before:absolute before:inset-y-0 before:left-0 before:w-0.5",
			tone && toneBarClasses[tone],
			(href || onclick) &&
				"hover:border-border-strong focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 transition-colors outline-none",
			className
		)
	);
</script>

{#snippet content()}
	<div class="flex items-center justify-between gap-2">
		<span class="text-muted-foreground text-xs font-medium">{label}</span>
		{#if Icon}
			<Icon class="text-subtle-foreground size-4 shrink-0" aria-hidden="true" />
		{/if}
	</div>
	<div class="flex items-baseline gap-1 text-2xl font-semibold tabular-nums">
		{#if typeof value === "string"}
			{value}
		{:else}
			{@render value()}
		{/if}
		{#if unit}
			<span class="text-subtle-foreground text-sm font-normal">{unit}</span>
		{/if}
	</div>
	{#if hint}
		<div class="text-muted-foreground text-xs">
			{#if typeof hint === "string"}
				{hint}
			{:else}
				{@render hint()}
			{/if}
		</div>
	{/if}
{/snippet}

{#if href?.startsWith("/")}
	<a {href} use:link class={cardClass}>
		{@render content()}
	</a>
{:else if href}
	<a {href} class={cardClass}>
		{@render content()}
	</a>
{:else if onclick}
	<button type="button" {onclick} class={cn(cardClass, "w-full cursor-pointer text-left")}>
		{@render content()}
	</button>
{:else}
	<div class={cardClass}>
		{@render content()}
	</div>
{/if}

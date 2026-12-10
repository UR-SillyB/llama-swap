<script lang="ts">
	import type { Component } from "svelte";
	import { link } from "svelte-spa-router";
	import { cn } from "$lib/utils.js";

	interface Props {
		label: string;
		value: string;
		unit?: string;
		hint: string;
		href: string;
		icon?: Component;
		/** 0-100; omitted renders no bar. */
		percent?: number;
		tone?: "default" | "success" | "warning" | "destructive";
		/** Paint the value in the primary accent (live speed / usage cards). */
		valueAccent?: boolean;
		class?: string;
	}

	let {
		label,
		value,
		unit,
		hint,
		href,
		icon: Icon,
		percent,
		tone = "default",
		valueAccent = false,
		class: className,
	}: Props = $props();

	const barClass = $derived({
		default: "bg-primary",
		success: "bg-success",
		warning: "bg-warning",
		destructive: "bg-destructive",
	}[tone]);
	const width = $derived(percent === undefined ? undefined : `${Math.min(100, Math.max(0, percent))}%`);
</script>

<a
	{href}
	use:link
	class={cn(
		"bg-card hover:border-primary/50 hover:shadow-sm focus-visible:ring-ring/50 flex flex-col gap-2 rounded-xl border p-4 shadow-2xs outline-none transition-all duration-150 hover:-translate-y-0.5 focus-visible:ring-2",
		className,
	)}
>
	<div class="flex items-center justify-between gap-2">
		<span class="text-muted-foreground text-xs font-medium">{label}</span>
		{#if Icon}
			<Icon class="text-subtle-foreground size-4 shrink-0" aria-hidden="true" />
		{/if}
	</div>
	<div
		class={cn(
			"flex items-baseline gap-1 font-mono text-2xl font-bold tracking-tight tabular-nums",
			valueAccent && "text-primary",
		)}
	>
		{value}
		{#if unit}
			<span class="text-subtle-foreground text-sm font-normal">{unit}</span>
		{/if}
	</div>
	{#if width !== undefined}
		<div class="bg-muted h-1.5 overflow-hidden rounded-full">
			<div class={cn("h-full rounded-full transition-[width] duration-300", barClass)} style:width={width}></div>
		</div>
	{/if}
	<div class="text-muted-foreground text-xs">{hint}</div>
</a>
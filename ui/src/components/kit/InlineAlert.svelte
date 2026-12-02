<script lang="ts">
	import type { Component, Snippet } from "svelte";
	import { CircleAlert, CircleCheck, Info, TriangleAlert } from "@lucide/svelte";
	import { cn } from "$lib/utils.js";
	import type { Tone } from "$lib/status";

	interface Props {
		tone: Tone;
		title: string;
		description?: string;
		class?: string;
		/** Rendered at the right edge (ml-auto), wraps below on narrow screens. */
		action?: Snippet;
	}

	let { tone, title, description, class: className, action }: Props = $props();

	const icons: Record<Tone, Component> = {
		neutral: Info,
		brand: Info,
		success: CircleCheck,
		warning: TriangleAlert,
		destructive: CircleAlert,
		info: Info,
	};

	const containerClasses: Record<Tone, string> = {
		neutral: "border-border/60 bg-muted",
		brand: "border-primary/20 bg-primary/10",
		success: "border-success/20 bg-success/10",
		warning: "border-warning/20 bg-warning/10",
		destructive: "border-destructive/20 bg-destructive/10",
		info: "border-info/20 bg-info/10",
	};

	const iconClasses: Record<Tone, string> = {
		neutral: "text-muted-foreground",
		brand: "text-primary",
		success: "text-success",
		warning: "text-warning",
		destructive: "text-destructive",
		info: "text-info",
	};

	const titleClasses: Record<Tone, string> = {
		neutral: "text-foreground",
		brand: "text-foreground",
		success: "text-success-fg",
		warning: "text-warning-fg",
		destructive: "text-destructive-fg",
		info: "text-info-fg",
	};

	const Icon = $derived(icons[tone]);
</script>

<div
	role={tone === "destructive" || tone === "warning" ? "alert" : "status"}
	class={cn(
		"flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5 text-sm",
		containerClasses[tone],
		className
	)}
>
	<Icon class={cn("size-4 shrink-0", iconClasses[tone])} aria-hidden="true" />
	<div class="min-w-0 flex-1 basis-48">
		<div class={cn("font-medium", titleClasses[tone])}>{title}</div>
		{#if description}
			<div class="text-muted-foreground">{description}</div>
		{/if}
	</div>
	{#if action}
		<div class="ml-auto flex shrink-0 items-center gap-2">
			{@render action()}
		</div>
	{/if}
</div>

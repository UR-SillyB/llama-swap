<script lang="ts">
	import type { Snippet } from "svelte";
	import { cn } from "$lib/utils.js";
	import type { Tone } from "$lib/status";

	interface Props {
		tone: Tone;
		dot?: boolean;
		size?: "sm" | "md";
		title?: string;
		class?: string;
		children: Snippet;
	}

	let { tone, dot = false, size = "md", title, class: className, children }: Props = $props();

	// Whole class strings: Tailwind must see every variant literally.
	const toneClasses: Record<Tone, string> = {
		neutral: "border-border/60 bg-muted text-foreground",
		brand: "border-primary/20 bg-primary/10 text-primary",
		success: "border-success/20 bg-success/10 text-success-fg",
		warning: "border-warning/20 bg-warning/10 text-warning-fg",
		destructive: "border-destructive/20 bg-destructive/10 text-destructive-fg",
		info: "border-info/20 bg-info/10 text-info-fg",
	};

	const dotClasses: Record<Tone, string> = {
		neutral: "bg-muted-foreground/60",
		brand: "bg-primary",
		success: "bg-success",
		warning: "bg-warning",
		destructive: "bg-destructive",
		info: "bg-info",
	};
</script>

<span
	{title}
	class={cn(
		"inline-flex h-6 w-fit items-center gap-1.5 rounded-md border px-2 text-xs font-medium",
		size === "sm" && "h-5 px-1.5",
		toneClasses[tone],
		className
	)}
>
	{#if dot}
		<span class={cn("size-2 shrink-0 rounded-full", dotClasses[tone])} aria-hidden="true"></span>
	{/if}
	{@render children()}
</span>

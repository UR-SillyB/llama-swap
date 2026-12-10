<script lang="ts">
	import type { Snippet } from "svelte";
	import { cn } from "$lib/utils.js";

	type Layout = "dashboard" | "detail" | "workbench" | "form";

	interface Props {
		layout: Layout;
		class?: string;
		children: Snippet;
	}

	let { layout, class: className, children }: Props = $props();

	const layoutClasses: Record<Layout, string> = {
		// A/B: page scrolls as a whole inside a centered, capped column.
		dashboard: "mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6",
		detail: "mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6",
		// D: narrow centered column (settings).
		form: "mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-4 sm:px-6 sm:py-6",
		// C: fills the remaining height; the page owns padding and internal scroll.
		workbench: "flex h-full min-h-0 w-full flex-col",
	};
</script>

<div class={cn(layoutClasses[layout], className)}>
	{@render children()}
</div>

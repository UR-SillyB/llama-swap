<script lang="ts">
	import type { Component, Snippet } from "svelte";
	import { cn } from "$lib/utils.js";

	interface Props {
		icon?: Component;
		/** Optional: callers that only render children may omit it. */
		title?: string;
		description?: string;
		class?: string;
		/** Buttons under the content, e.g. a primary next step. */
		action?: Snippet;
		/** Replaces the default icon/title/description block entirely. */
		children?: Snippet;
	}

	let { icon: Icon, title, description, class: className, action, children }: Props = $props();
</script>

<div class={cn("flex flex-col items-center justify-center gap-2 px-4 py-10 text-center", className)}>
	{#if children}
		{@render children()}
	{:else}
		{#if Icon}
			<Icon class="text-subtle-foreground size-10" aria-hidden="true" />
		{/if}
		<div class="text-sm font-medium">{title}</div>
		{#if description}
			<div class="text-muted-foreground max-w-sm text-xs">{description}</div>
		{/if}
	{/if}
	{#if action}
		<div class="mt-2 flex items-center justify-center gap-2">
			{@render action()}
		</div>
	{/if}
</div>

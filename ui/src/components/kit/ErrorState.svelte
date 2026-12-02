<script lang="ts">
	import { CircleAlert } from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import { cn } from "$lib/utils.js";
	import EmptyState from "../EmptyState.svelte";

	interface Props {
		title?: string;
		message: string;
		onretry?: () => void;
		class?: string;
	}

	let { title = "加载失败", message, onretry, class: className }: Props = $props();
</script>

<EmptyState {title} description={message} class={cn(className)}>
	{#snippet children()}
		<CircleAlert class="text-destructive size-10" aria-hidden="true" />
		<div class="text-sm font-medium">{title}</div>
		<div class="text-muted-foreground max-w-sm text-xs">{message}</div>
	{/snippet}
	{#snippet action()}
		{#if onretry}
			<Button variant="outline" size="sm" onclick={onretry}>重试</Button>
		{/if}
	{/snippet}
</EmptyState>

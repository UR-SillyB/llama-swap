<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import { cn } from "$lib/utils.js";
	import CopyButton from "./CopyButton.svelte";

	interface Props {
		code: string;
		language?: string;
		title?: string;
		/** Render bullets instead of the code until the user reveals it. */
		masked?: boolean;
		/** Label for the reveal toggle; defaults to 显示 / 隐藏. */
		maskLabel?: string;
		wrap?: boolean;
		/** Inline max-height for the pre, e.g. "24rem" (internal scroll). */
		maxHeight?: string;
		class?: string;
	}

	let {
		code,
		language,
		title,
		masked = false,
		maskLabel,
		wrap = false,
		maxHeight,
		class: className,
	}: Props = $props();

	let revealed = $state(false);

	const heading = $derived(title ?? language ?? "");
	// The copy button always copies the real code, masked or not.
	const maskToggleLabel = $derived(revealed ? "隐藏" : (maskLabel ?? "显示"));
</script>

<div class={cn("flex min-w-0 flex-col gap-1.5", className)}>
	<div class="flex items-center justify-between gap-2">
		{#if heading}
			<span class="text-muted-foreground truncate font-mono text-xs">{heading}</span>
		{:else}
			<span></span>
		{/if}
		<div class="flex shrink-0 items-center gap-1">
			{#if masked}
				<Button variant="ghost" size="xs" onclick={() => (revealed = !revealed)}>
					{maskToggleLabel}
				</Button>
			{/if}
			<CopyButton text={code} size="icon-xs" />
		</div>
	</div>
	<pre
		class={cn(
			"bg-surface-sunken overflow-auto rounded-lg border p-3 font-mono text-xs leading-5",
			wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre"
		)}
		style={maxHeight ? `max-height: ${maxHeight}` : undefined}
	><code>{masked && !revealed ? "••••••••" : code}</code></pre>
</div>

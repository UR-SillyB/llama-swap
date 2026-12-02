<script lang="ts">
	import { Check, Copy } from "@lucide/svelte";
	import { Button, type ButtonVariant } from "$lib/components/ui/button/index.js";
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { copyText } from "$lib/clipboard";
	import { cn } from "$lib/utils.js";
	import { toast } from "../../stores/toast.js";
	import { createCopyFeedback } from "./copy-feedback";

	interface Props {
		text: string;
		/** aria-label (icon-only sizes) and visible text for size="sm". */
		label?: string;
		size?: "icon-sm" | "icon-xs" | "sm";
		variant?: ButtonVariant;
		class?: string;
	}

	let { text, label = "复制", size = "icon-sm", variant = "ghost", class: className }: Props = $props();

	let buttonEl = $state<HTMLButtonElement | null>(null);
	let copied = $state(false);

	const feedback = createCopyFeedback({ onChange: (v) => (copied = v) });

	// Cancel the revert timer when the button unmounts.
	$effect(() => () => feedback.destroy());

	async function handleCopy(): Promise<void> {
		// Inside a dialog the focus trap fights the clipboard fallback's hidden
		// textarea, so park the textarea inside the dialog (see clipboard.ts).
		const container = buttonEl?.closest('[role="dialog"]') as HTMLElement | null;
		const ok = await copyText(text, container);
		if (ok) {
			feedback.trigger();
		} else {
			toast.error("复制失败");
		}
	}

	const iconSize = $derived(size === "icon-xs" ? "size-3" : size === "sm" ? "size-3.5" : "size-4");
</script>

<span class={cn("inline-flex", className)}>
	<!-- Announces the copy result to screen readers. -->
	<span class="sr-only" aria-live="polite">{copied ? "已复制" : ""}</span>

	{#if size === "sm"}
		<Button bind:ref={buttonEl} {variant} size="sm" onclick={handleCopy}>
			{#if copied}
				<Check class="text-success {iconSize}" />
			{:else}
				<Copy class={iconSize} />
			{/if}
			{label}
		</Button>
	{:else}
		<Tooltip.Root>
			<Tooltip.Trigger>
				{#snippet child({ props })}
					<Button
						bind:ref={buttonEl}
						{...props}
						{variant}
						{size}
						aria-label={copied ? "已复制" : label}
						onclick={handleCopy}
					>
						{#if copied}
							<Check class="text-success {iconSize}" />
						{:else}
							<Copy class={iconSize} />
						{/if}
					</Button>
				{/snippet}
			</Tooltip.Trigger>
			<Tooltip.Content>{label}</Tooltip.Content>
		</Tooltip.Root>
	{/if}
</span>

<script lang="ts">
	import { Loader2 } from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { cn } from "$lib/utils.js";
	import type { Snippet } from "svelte";

	interface Props {
		open?: boolean;
		title: string;
		description?: string;
		confirmLabel: string;
		cancelLabel?: string;
		tone?: "default" | "destructive";
		/** Also disables the buttons while an async onconfirm is running. */
		loading?: boolean;
		onconfirm?: () => void | Promise<void>;
		oncancel?: () => void;
		class?: string;
		/** Extra content between description and buttons. */
		children?: Snippet;
	}

	let {
		open = $bindable(false),
		title,
		description,
		confirmLabel,
		cancelLabel = "取消",
		tone = "default",
		loading = false,
		onconfirm,
		oncancel,
		class: className,
		children,
	}: Props = $props();

	let busy = $state(false);
	let justConfirmed = false;
	let cancelRef = $state<HTMLButtonElement | null>(null);
	let confirmRef = $state<HTMLButtonElement | null>(null);

	const working = $derived(loading || busy);

	function handleOpenChange(next: boolean): void {
		if (!next && !justConfirmed) {
			oncancel?.();
		}
		justConfirmed = false;
	}

	// Focus the confirm button for destructive actions (deliberate), the cancel
	// button otherwise (safe by default).
	function handleOpenAutoFocus(event: Event): void {
		event.preventDefault();
		const target = tone === "destructive" ? confirmRef : cancelRef;
		queueMicrotask(() => target?.focus());
	}

	async function handleConfirm(): Promise<void> {
		if (working) return;
		try {
			const result = onconfirm?.();
			if (result instanceof Promise) {
				busy = true;
				await result;
			}
			justConfirmed = true;
			open = false;
		} catch (err) {
			// Keep the dialog open; the action is expected to surface its own error.
			console.error("ConfirmDialog onconfirm failed:", err);
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open onOpenChange={handleOpenChange}>
	<Dialog.Content class={cn("z-[60]", className)} onOpenAutoFocus={handleOpenAutoFocus}>
		<Dialog.Title>{title}</Dialog.Title>
		{#if description}
			<Dialog.Description>{description}</Dialog.Description>
		{/if}
		{#if children}
			{@render children()}
		{/if}
		<div class="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} variant="outline" bind:ref={cancelRef} disabled={working}>
						{cancelLabel}
					</Button>
				{/snippet}
			</Dialog.Close>
			<Button
				bind:ref={confirmRef}
				variant={tone === "destructive" ? "destructive" : "default"}
				class={tone === "destructive" ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
				disabled={working}
				onclick={handleConfirm}
			>
				{#if working}
					<Loader2 class="size-4 animate-spin" />
				{/if}
				{confirmLabel}
			</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>

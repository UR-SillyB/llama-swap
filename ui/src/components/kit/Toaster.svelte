<script lang="ts">
	import type { Component } from "svelte";
	import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { cn } from "$lib/utils.js";
	import { toasts, toast, type ToastType } from "../../stores/toast.js";

	const icons: Record<ToastType, Component> = {
		success: CircleCheck,
		error: CircleAlert,
		warning: TriangleAlert,
		info: Info,
	};

	const iconClasses: Record<ToastType, string> = {
		success: "text-success",
		error: "text-destructive",
		warning: "text-warning",
		info: "text-info",
	};

	function handleAction(event: MouseEvent, id: number): void {
		event.stopPropagation();
		toast.dismiss(id);
	}
</script>

{#if $toasts.length > 0}
	<div
		role="status"
		aria-live="polite"
		class="fixed right-4 bottom-4 z-[70] flex w-80 flex-col gap-2 max-sm:inset-x-4 max-sm:bottom-4 max-sm:w-auto"
	>
		{#each $toasts as t (t.id)}
			{@const Icon = icons[t.type]}
			<div
				data-slot="toast"
				role="button"
				tabindex="-1"
				class="bg-popover text-popover-foreground animate-in fade-in-0 slide-in-from-bottom-1 flex w-full cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm shadow-lg duration-120 max-sm:shadow-none"
				onclick={() => toast.dismiss(t.id)}
				onkeydown={(e) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						toast.dismiss(t.id);
					}
				}}
			>
				<Icon class={cn("mt-0.5 size-4 shrink-0", iconClasses[t.type])} aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<div class="break-words">{t.message}</div>
					{#if t.action}
						<Button
							variant="outline"
							size="sm"
							class="mt-1.5"
							onclick={(e) => {
								e.stopPropagation();
								t.action?.onClick();
								toast.dismiss(t.id);
							}}
						>
							{t.action.label}
						</Button>
					{/if}
				</div>
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="ghost"
								size="icon-xs"
								class="-mt-1 -mr-1 shrink-0"
								aria-label="关闭"
								onclick={(e) => handleAction(e, t.id)}
							>
								<X class="size-3.5" />
							</Button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content>关闭</Tooltip.Content>
				</Tooltip.Root>
			</div>
		{/each}
	</div>
{/if}

<style>
	/* No idle animation for users who ask for reduced motion. */
	@media (prefers-reduced-motion: reduce) {
		[data-slot="toast"] {
			animation: none;
			transition: none;
		}
	}
</style>

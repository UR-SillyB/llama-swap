<script lang="ts">
	import { Loader2, Pause, Play } from "@lucide/svelte";
	import { inferencePaused, resumeInference } from "../../stores/api";
	import { connectionState } from "../../stores/theme";
	import { toast } from "../../stores/toast.js";

	interface Props {
		/** Measured banner height in px; App.svelte feeds --banner-h from it. */
		height?: number;
	}

	let { height = $bindable(0) }: Props = $props();

	let resuming = $state(false);
	let showDisconnect = $state(false);

	// Only an outage that lasts 3 s becomes a banner; brief blips never show.
	// Reconnecting (or the initial "connecting" state) cancels the timer.
	$effect(() => {
		if ($connectionState === "disconnected") {
			const timer = setTimeout(() => (showDisconnect = true), 3000);
			return () => clearTimeout(timer);
		}
		showDisconnect = false;
	});

	let visible = $derived($inferencePaused || showDisconnect);

	// No banner in the DOM means nothing to measure: report 0 so the layout
	// (--banner-h) collapses instead of keeping the stale height.
	$effect(() => {
		if (!visible) height = 0;
	});

	async function handleResume(): Promise<void> {
		resuming = true;
		try {
			await resumeInference();
		} catch (error) {
			toast.error(`恢复推理失败: ${error instanceof Error ? error.message : String(error)}`);
		} finally {
			resuming = false;
		}
	}
</script>

{#if $inferencePaused}
	<div
		bind:clientHeight={height}
		role="status"
		aria-live="polite"
		class="border-warning/30 bg-warning/10 text-warning-fg fixed inset-x-0 top-0 z-40 flex min-h-9 items-center justify-center gap-2 border-b px-4 py-1 text-sm font-medium"
	>
		<Pause class="size-4 shrink-0" aria-hidden="true" />
		<span class="truncate">推理已暂停，所有推理请求将被拒绝</span>
		<button
			type="button"
			class="focus-visible:ring-ring/50 ml-1 flex h-6 shrink-0 items-center gap-1 rounded-md border border-warning/40 bg-card px-2 text-xs font-medium hover:bg-muted disabled:pointer-events-none disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2"
			onclick={handleResume}
			disabled={resuming}
		>
			{#if resuming}
				<Loader2 class="size-3 animate-spin" aria-hidden="true" />
			{:else}
				<Play class="size-3" aria-hidden="true" />
			{/if}
			恢复推理
		</button>
	</div>
{:else if showDisconnect}
	<div
		bind:clientHeight={height}
		role="status"
		aria-live="polite"
		class="border-destructive/20 bg-destructive/10 text-destructive-fg fixed inset-x-0 top-0 z-40 flex min-h-9 items-center justify-center gap-2 border-b px-4 py-1 text-sm font-medium"
	>
		<span class="truncate">与服务器的连接已断开，正在重连…</span>
	</div>
{/if}

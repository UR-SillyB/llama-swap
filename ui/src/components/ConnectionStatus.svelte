<script lang="ts">
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { cn } from "$lib/utils.js";
	import type { Tone } from "$lib/status.js";
	import { StateDot } from "./kit/index.js";
	import { connectionState } from "../stores/theme";

	interface Props {
		showLabel?: boolean;
		class?: string;
	}

	let { showLabel = false, class: className }: Props = $props();

	// State colours only express state; the label (or aria-label below) keeps
	// the meaning when colour alone is not enough.
	const tones: Record<string, Tone> = {
		connected: "success",
		connecting: "warning",
		disconnected: "destructive",
	};
	const labels: Record<string, string> = {
		connected: "已连接",
		connecting: "正在连接",
		disconnected: "连接已断开",
	};

	let tone = $derived(tones[$connectionState] ?? "neutral");
	let label = $derived(labels[$connectionState] ?? "未知状态");
	let tooltipText = $derived(`事件流: ${label}`);
</script>

<Tooltip.Root>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			<div
				{...props}
				role="status"
				class={cn(
					"text-muted-foreground flex items-center gap-1.5 rounded-md px-0.5 py-0.5 text-xs font-medium",
					className,
				)}
			>
				<!-- Pulse only while connecting; never an idle infinite animation. -->
				<StateDot {tone} pulse={$connectionState === "connecting"} {label} />
				{#if showLabel}
					<span class="hidden md:inline">{label}</span>
				{/if}
			</div>
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Content>{tooltipText}</Tooltip.Content>
</Tooltip.Root>

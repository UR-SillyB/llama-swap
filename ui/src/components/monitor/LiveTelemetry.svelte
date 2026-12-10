<script lang="ts">
	import { Cpu, Database, Gauge, MemoryStick, PowerOff } from "@lucide/svelte";
	import {
		CodeBlock,
		EmptyState,
		ErrorState,
		Panel,
		SkeletonStat,
		StatCard,
		StatusBadge,
	} from "../kit/index.js";
	import TimeChart, { type ChartSeries } from "../perf/TimeChart.svelte";
	import { createResource } from "$lib/resource.js";
	import { fetchPerformanceSnapshot } from "../../stores/api.js";
	import { formatBytes, formatUsedTotal, niceMax, shortGpuName } from "$lib/perfData.js";
	import type { PerformanceSnapshot } from "$lib/types.js";

	const POLL_MS = 5_000;
	const MAX_SAMPLES = 120;
	const DISABLED_CONFIG = `performance:
  # 当前配置：关闭全部性能监控
  disabled: true
  # 恢复监控：删除上一行，或改为 disabled: false 后重启`;

	interface Sample {
		t: number;
		gpuUtil?: number;
		gpuMemUsed?: number;
		gpuMemTotal?: number;
		gpuTemp?: number;
		gpuPower?: number;
		cpu?: number;
		memUsed?: number;
		memTotal?: number;
	}

	const snapshotRes = createResource<PerformanceSnapshot | null>(
		"monitor:live-snapshot",
		() => fetchPerformanceSnapshot(),
		{ pollMs: POLL_MS },
	);

	// Plain rolling buffer plus a state revision: the snapshot effect never
	// reads the buffer, so appending a sample cannot retrigger the effect.
	let samples: Sample[] = [];
	let historyRevision = $state(0);

	const C1 = "var(--chart-1)";
	const C2 = "var(--chart-2)";
	const C3 = "var(--chart-3)";

	const latest = $derived.by(() => {
		void historyRevision;
		return samples[samples.length - 1];
	});

	const gpuDevices = $derived(($snapshotRes.data?.devices ?? []).filter((device) => device.kind === "gpu"));

	const deviceRows = $derived.by(() => {
		void historyRevision;
		const snapshot = $snapshotRes.data;
		if (!snapshot?.enabled) return [];
		return gpuDevices.map((device) => {
			const metrics = snapshot.metrics.filter((metric) => metric.device === device.id);
			const read = (name: string) => metrics.find((metric) => metric.metric === name)?.value;
			return {
				device,
				util: read("gpu.util"),
				memUsed: read("gpu.mem.used"),
				memTotal: read("gpu.mem.total"),
				temp: read("gpu.temp") ?? read("gpu.mem.temp"),
				power: read("gpu.power"),
			};
		});
	});

	const chartData = $derived.by(() => {
		void historyRevision;
		if (samples.length < 2) return null;
		const from = samples[0].t;
		const to = samples[samples.length - 1].t;
		const points = (pick: (sample: Sample) => number | undefined): { t: number[]; v: number[] } => {
			const t: number[] = [];
			const v: number[] = [];
			for (const sample of samples) {
				const value = pick(sample);
				if (value === undefined) continue;
				t.push(sample.t);
				v.push(value);
			}
			return { t, v };
		};
		const gpuUtil = points((s) => s.gpuUtil);
		const gpuMem = points((s) => s.gpuMemUsed);
		const cpu = points((s) => s.cpu);
		const mem = points((s) => s.memUsed);
		const temp = points((s) => s.gpuTemp);
		const power = points((s) => s.gpuPower);
		return {
			from,
			to,
			maxGap: Math.max(POLL_MS * 3, 15_000),
			gpuUtil,
			gpuMem,
			cpu,
			mem,
			temp,
			power,
			memTotal: latest?.gpuMemTotal,
			gpuMemMax: niceMax(Math.max(1, ...gpuMem.v)),
			cpuMax: 100,
			memMax: latest?.memTotal ?? niceMax(Math.max(1, ...mem.v)),
			tempMax: Math.max(90, ...temp.v.map((v) => v + 5)),
			powerMax: niceMax(Math.max(50, ...power.v)),
		};
	});

	const series = $derived.by<{ gpu: ChartSeries[]; system: ChartSeries[]; thermal: ChartSeries[] }>(() => {
		const data = chartData;
		if (!data) return { gpu: [], system: [], thermal: [] };
		return {
			gpu: [{ points: data.gpuUtil, color: C1, fill: true }],
			system: [{ points: data.cpu, color: C1, fill: true }],
			thermal: [
				{ points: data.temp, color: C3, fill: false },
				{ points: data.power, color: C2, fill: false, thin: true },
			],
		};
	});

	function percent(value: number | undefined): string {
		return value === undefined ? "—" : `${value.toFixed(0)}%`;
	}

	function bytes(value: number | undefined): string {
		return value === undefined ? "—" : formatBytes(value);
	}

	function record(snapshot: PerformanceSnapshot): void {
		const t = snapshot.now || Date.now();
		const devices = new Map(snapshot.devices.map((device) => [device.id, device]));
		const read = (deviceId: string, name: string) =>
			snapshot.metrics.find((metric) => metric.device === deviceId && metric.metric === name)?.value;

		let gpuUtilSum = 0;
		let gpuUtilCount = 0;
		let gpuMemUsed = 0;
		let gpuMemTotal = 0;
		let gpuTemp: number | undefined;
		let gpuPower = 0;
		let hasPower = false;
		for (const device of snapshot.devices) {
			if (device.kind !== "gpu") continue;
			const util = read(device.id, "gpu.util");
			const used = read(device.id, "gpu.mem.used");
			const total = read(device.id, "gpu.mem.total");
			const temp = read(device.id, "gpu.temp") ?? read(device.id, "gpu.mem.temp");
			const power = read(device.id, "gpu.power");
			if (util !== undefined) {
				gpuUtilSum += util;
				gpuUtilCount++;
			}
			if (used !== undefined) gpuMemUsed += used;
			if (total !== undefined) gpuMemTotal += total;
			if (temp !== undefined && (gpuTemp === undefined || temp > gpuTemp)) gpuTemp = temp;
			if (power !== undefined) {
				gpuPower += power;
				hasPower = true;
			}
		}

		const systemId = [...devices.values()].find((device) => device.kind === "system")?.id;
		const sample: Sample = {
			t,
			gpuUtil: gpuUtilCount ? gpuUtilSum / gpuUtilCount : undefined,
			gpuMemUsed: gpuMemUsed || undefined,
			gpuMemTotal: gpuMemTotal || undefined,
			gpuTemp,
			gpuPower: hasPower ? gpuPower : undefined,
			cpu: systemId === undefined ? undefined : read(systemId, "cpu.util"),
			memUsed: systemId === undefined ? undefined : read(systemId, "mem.used"),
			memTotal: systemId === undefined ? undefined : read(systemId, "mem.total"),
		};
		samples.push(sample);
		if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES);
		historyRevision++;
	}

	$effect(() => {
		const snapshot = $snapshotRes.data;
		if (snapshot?.enabled) record(snapshot);
	});
</script>

{#if $snapshotRes.loading && !$snapshotRes.data}
	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
		<SkeletonStat />
		<SkeletonStat />
		<SkeletonStat />
		<SkeletonStat />
	</div>
{:else if $snapshotRes.error}
	<ErrorState message={$snapshotRes.error.message} onretry={() => void snapshotRes.refresh(true)} />
{:else if $snapshotRes.data && !$snapshotRes.data.enabled}
	<Panel>
		<div class="flex flex-col items-center gap-6 py-4">
			<EmptyState
				icon={PowerOff}
				title="性能监控已关闭"
				description="配置文件中设置了 performance.disabled: true。移除该配置并重启后即可恢复实时遥测。"
			/>
			<CodeBlock code={DISABLED_CONFIG} language="yaml" title="config.yaml" class="w-full max-w-md" />
		</div>
	</Panel>
{:else if !latest}
	<EmptyState
		icon={Gauge}
		title="暂无实时读数"
		description="监控器尚未上报数据；若持续为空，请检查 performance 配置和运行日志。"
	/>
{:else}
	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
		<StatCard
			label="GPU 平均利用率"
			value={percent(latest.gpuUtil)}
			unit={latest.gpuUtil === undefined ? undefined : "%"}
			icon={Gauge}
			hint={gpuDevices.length ? `${gpuDevices.length} 张 GPU · 5 秒刷新` : "未检测到 GPU"}
		/>
		<StatCard
			label="显存占用"
			value={latest.gpuMemUsed === undefined ? "—" : formatUsedTotal(latest.gpuMemUsed, latest.gpuMemTotal ?? latest.gpuMemUsed).split(" / ")[0]}
			unit={latest.gpuMemUsed === undefined || !latest.gpuMemTotal ? undefined : "GB"}
			icon={Database}
			hint={latest.gpuMemUsed !== undefined && latest.gpuMemTotal ? `共 ${formatBytes(latest.gpuMemTotal)} · ${percent((latest.gpuMemUsed / latest.gpuMemTotal) * 100)}` : "暂无显存读数"}
		/>
		<StatCard
			label="CPU"
			value={percent(latest.cpu)}
			unit={latest.cpu === undefined ? undefined : "%"}
			icon={Cpu}
			hint="系统所有逻辑核心的平均利用率"
		/>
		<StatCard
			label="系统内存"
			value={latest.memUsed === undefined ? "—" : formatUsedTotal(latest.memUsed, latest.memTotal ?? latest.memUsed).split(" / ")[0]}
			unit={latest.memUsed === undefined || !latest.memTotal ? undefined : "GB"}
			icon={MemoryStick}
			hint={latest.memUsed !== undefined && latest.memTotal ? `共 ${formatBytes(latest.memTotal)} · ${percent((latest.memUsed / latest.memTotal) * 100)}` : "暂无内存读数"}
		/>
	</div>

	<Panel title="实时曲线" description="最近 10 分钟的滚动采样；悬停图表可同步查看读数。">
		{#snippet actions()}
			<StatusBadge tone="neutral" size="sm">5s 刷新</StatusBadge>
		{/snippet}
		{#if chartData}
			<div class="grid gap-4 lg:grid-cols-3">
				<div>
					<h3 class="text-muted-foreground mb-2 text-xs font-medium">GPU 利用率</h3>
					<TimeChart
						series={series.gpu}
						from={chartData.from}
						to={chartData.to}
						yMax={100}
						height={72}
						maxGap={chartData.maxGap}
						label="GPU 利用率"
					/>
				</div>
				<div>
					<h3 class="text-muted-foreground mb-2 text-xs font-medium">CPU 利用率</h3>
					<TimeChart
						series={series.system}
						from={chartData.from}
						to={chartData.to}
						yMax={100}
						height={72}
						maxGap={chartData.maxGap}
						label="CPU 利用率"
					/>
				</div>
				<div>
					<h3 class="text-muted-foreground mb-2 text-xs font-medium">GPU 温度 / 功耗</h3>
					<TimeChart
						series={series.thermal}
						from={chartData.from}
						to={chartData.to}
						yMin={20}
						yMax={chartData.tempMax}
						height={72}
						maxGap={chartData.maxGap}
						label="GPU 温度与功耗"
					/>
				</div>
			</div>
		{:else}
			<p class="text-muted-foreground text-xs">正在收集第一个采样，请稍候…</p>
		{/if}
	</Panel>

	{#if deviceRows.length > 0}
		<Panel title="GPU 设备" description="每张加速卡的当前读数。">
			<div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
				{#each deviceRows as row (row.device.id)}
					<div class="bg-muted/30 border-border/70 rounded-xl border p-3">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<div class="truncate text-sm font-semibold" title={row.device.name}>
									{shortGpuName(row.device.name)}
								</div>
								<div class="text-muted-foreground truncate font-mono text-xs">{row.device.id}</div>
							</div>
							<StatusBadge tone="neutral" size="sm">#{row.device.index}</StatusBadge>
						</div>
						<dl class="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums">
							<div><dt class="text-muted-foreground">利用率</dt><dd class="font-medium">{percent(row.util)}</dd></div>
							<div><dt class="text-muted-foreground">温度</dt><dd class="font-medium">{row.temp === undefined ? "—" : `${row.temp.toFixed(0)}°C`}</dd></div>
							<div><dt class="text-muted-foreground">功耗</dt><dd class="font-medium">{row.power === undefined ? "—" : `${row.power.toFixed(0)} W`}</dd></div>
							<div><dt class="text-muted-foreground">显存</dt><dd class="font-medium">{row.memUsed === undefined ? "—" : bytes(row.memUsed)}</dd></div>
						</dl>
						{#if row.memUsed !== undefined && row.memTotal}
							<div class="bg-muted mt-2 h-1.5 overflow-hidden rounded-full">
								<div class="bg-primary h-full rounded-full" style:width={`${Math.min(100, (row.memUsed / row.memTotal) * 100)}%`}></div>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</Panel>
	{/if}
{/if}
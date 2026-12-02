<script lang="ts">
  import type { ActivityStatsData } from "../lib/types";
  import { persistentStore } from "../stores/persistent";
  import TokenHistogram from "./TokenHistogram.svelte";
  import { Activity, ChevronDown, ChevronUp, Layers, Timer, Zap } from "@lucide/svelte";
  import * as Card from "$lib/components/ui/card/index.js";
  import { Button } from "$lib/components/ui/button/index.js";

  interface Props {
    stats: ActivityStatsData | null;
    /** applied filter, so the cards can say what they describe */
    filtered?: boolean;
  }

  let { stats, filtered = false }: Props = $props();

  const nf = new Intl.NumberFormat();
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

  const total = $derived(stats?.total_requests ?? 0);
  const errors = $derived(stats?.error_requests ?? 0);
  const errorRate = $derived(total > 0 ? (errors / total) * 100 : 0);
  const estimated = $derived(stats?.estimated_requests ?? 0);
  const estimatedShare = $derived(total > 0 ? Math.round((estimated / total) * 100) : 0);
  const hasSpeed = $derived((stats?.p50_tokens_per_second ?? 0) > 0);

  const histogramCollapsed = persistentStore<boolean>("activity-histogram-collapsed", false);
</script>

<Card.Root class="relative gap-0 py-0">
  <Card.Header class="flex flex-row items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
    <div class="flex flex-wrap items-center gap-2.5">
      <h2 class="text-sm font-semibold">请求概览</h2>
      <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium">
        {filtered ? "跟随当前筛选" : "全部已记录请求"}
      </span>
    </div>
    <Button
      variant="ghost"
      size="sm"
      class="text-muted-foreground h-7 gap-1 px-2 text-xs"
      onclick={() => ($histogramCollapsed = !$histogramCollapsed)}
      title={$histogramCollapsed ? "展开分布图" : "收起分布图"}
      aria-expanded={!$histogramCollapsed}
    >
      <span class="hidden sm:inline">{$histogramCollapsed ? "展开分布图" : "收起分布图"}</span>
      {#if $histogramCollapsed}
        <ChevronDown class="size-3.5" />
      {:else}
        <ChevronUp class="size-3.5" />
      {/if}
    </Button>
  </Card.Header>

  <Card.Content class="p-4">
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div class="bg-muted/35 border-border/60 flex flex-col justify-between rounded-xl border p-3.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-muted-foreground text-xs font-medium">请求总数</span>
          <span class="bg-primary/10 text-primary flex size-6 items-center justify-center rounded-lg">
            <Activity class="size-3.5" />
          </span>
        </div>
        <div class="mt-2 text-2xl leading-none font-bold tracking-tight tabular-nums" title={nf.format(total)}>
          <span class="lg:hidden">{compact.format(total)}</span>
          <span class="hidden lg:inline">{nf.format(total)}</span>
        </div>
        <div class="text-muted-foreground mt-2 text-xs tabular-nums">
          {#if errors > 0}
            <span class="text-destructive font-medium">{errors} 次失败 · {errorRate.toFixed(1)}%</span>
          {:else}
            <span class="text-emerald-600 dark:text-emerald-400">全部请求均正常响应</span>
          {/if}
        </div>
      </div>

      <div class="bg-muted/35 border-border/60 flex flex-col justify-between rounded-xl border p-3.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-muted-foreground text-xs font-medium">生成速度 (P50)</span>
          <span class="bg-sky-500/10 text-sky-600 dark:text-sky-400 flex size-6 items-center justify-center rounded-lg">
            <Zap class="size-3.5" />
          </span>
        </div>
        <div class="mt-2 text-2xl leading-none font-bold tracking-tight tabular-nums">
          {#if hasSpeed}
            {(stats?.p50_tokens_per_second ?? 0).toFixed(1)}
            <span class="text-muted-foreground text-xs font-normal">tok/s</span>
          {:else}
            <span class="text-muted-foreground text-base font-normal">暂无数据</span>
          {/if}
        </div>
        <div class="text-muted-foreground mt-2 text-xs tabular-nums">
          {#if hasSpeed}
            <span title="总生成 Token 数 ÷ 总生成耗时；慢速模型生成越多，权重越大">
              按 Token 加权平均 {(stats?.avg_tokens_per_second ?? 0).toFixed(1)} tok/s
            </span>
          {:else}
            等待产生流式输出
          {/if}
        </div>
      </div>

      <div class="bg-muted/35 border-border/60 flex flex-col justify-between rounded-xl border p-3.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-muted-foreground text-xs font-medium">首字延迟 (P50)</span>
          <span class="bg-amber-500/10 text-amber-600 dark:text-amber-400 flex size-6 items-center justify-center rounded-lg">
            <Timer class="size-3.5" />
          </span>
        </div>
        <div class="mt-2 text-2xl leading-none font-bold tracking-tight tabular-nums">
          {#if (stats?.p50_ttft_ms ?? 0) > 0}
            {nf.format(Math.round(stats?.p50_ttft_ms ?? 0))}
            <span class="text-muted-foreground text-xs font-normal">ms</span>
          {:else}
            <span class="text-muted-foreground text-base font-normal">暂无数据</span>
          {/if}
        </div>
        <div class="text-muted-foreground mt-2 text-xs tabular-nums">
          {#if (stats?.p50_ttft_ms ?? 0) > 0}
            已剔除排队与冷启动加载时间
          {:else}
            等待产生首字响应
          {/if}
        </div>
      </div>

      <div class="bg-muted/35 border-border/60 flex flex-col justify-between rounded-xl border p-3.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-muted-foreground text-xs font-medium">累计输出 Token</span>
          <span class="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex size-6 items-center justify-center rounded-lg">
            <Layers class="size-3.5" />
          </span>
        </div>
        <div class="mt-2 text-2xl leading-none font-bold tracking-tight tabular-nums" title={nf.format(stats?.total_output_tokens ?? 0)}>
          <span class="lg:hidden">{compact.format(stats?.total_output_tokens ?? 0)}</span>
          <span class="hidden lg:inline">{nf.format(stats?.total_output_tokens ?? 0)}</span>
        </div>
        <div class="text-muted-foreground mt-2 text-xs tabular-nums">
          输入 {compact.format(stats?.total_input_tokens ?? 0)} · 缓存命中 {compact.format(stats?.total_cache_tokens ?? 0)}
        </div>
      </div>
    </div>

    {#if estimated > 0}
      <p class="text-muted-foreground mt-3 text-xs">
        注：{estimated} 条记录（{estimatedShare}%）的速度由 llama-swap 根据耗时推算（上游未上报精确速度），其余均为模型服务实测值。
      </p>
    {/if}

    {#if !$histogramCollapsed}
      <div class="mt-4 grid gap-6 border-t border-border/70 pt-4 md:grid-cols-2">
        <div class="min-w-0">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-semibold text-foreground">提示词预填充速度分布</span>
            <span class="text-muted-foreground text-[11px]">Prompt Processing</span>
          </div>
          {#if stats?.prompt_histogram}
            <TokenHistogram data={stats.prompt_histogram} unit="tok/s" />
          {:else}
            <div class="bg-muted/25 text-muted-foreground rounded-lg border border-dashed py-10 text-center text-xs">
              暂无提示词处理速度数据
            </div>
          {/if}
        </div>
        <div class="min-w-0">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-xs font-semibold text-foreground">Token 生成速度分布</span>
            <span class="text-muted-foreground text-[11px]">Token Generation</span>
          </div>
          {#if stats?.gen_histogram}
            <TokenHistogram data={stats.gen_histogram} unit="tok/s" />
          {:else}
            <div class="bg-muted/25 text-muted-foreground rounded-lg border border-dashed py-10 text-center text-xs">
              暂无生成速度数据
            </div>
          {/if}
        </div>
      </div>
    {/if}
  </Card.Content>
</Card.Root>

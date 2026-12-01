<script lang="ts">
  import type { ActivityStatsData } from "../lib/types";
  import { persistentStore } from "../stores/persistent";
  import TokenHistogram from "./TokenHistogram.svelte";
  import { ChevronDown, ChevronUp } from "@lucide/svelte";
  import * as Card from "$lib/components/ui/card/index.js";
  import { Button } from "$lib/components/ui/button/index.js";

  interface Props {
    stats: ActivityStatsData | null;
    /** applied filter, so the cards can say what they describe */
    filtered?: boolean;
  }

  let { stats, filtered = false }: Props = $props();

  const nf = new Intl.NumberFormat();
  // smaller screens get larger units (e.g. 309.7M) so the numbers don't collide
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

  const total = $derived(stats?.total_requests ?? 0);
  const errors = $derived(stats?.error_requests ?? 0);
  const errorRate = $derived(total > 0 ? (errors / total) * 100 : 0);
  // rows whose speed is a llama-swap estimate rather than an upstream measurement
  const estimated = $derived(stats?.estimated_requests ?? 0);
  const estimatedShare = $derived(total > 0 ? Math.round((estimated / total) * 100) : 0);
  const hasSpeed = $derived((stats?.p50_tokens_per_second ?? 0) > 0);

  const histogramCollapsed = persistentStore<boolean>("activity-histogram-collapsed", false);
</script>

<Card.Root class="relative p-3">
  <Button
    variant="ghost"
    size="icon-xs"
    class="text-muted-foreground absolute right-2 top-2 rounded-full"
    onclick={() => ($histogramCollapsed = !$histogramCollapsed)}
    title={$histogramCollapsed ? "展开分布图" : "收起分布图"}
    aria-expanded={!$histogramCollapsed}
  >
    {#if $histogramCollapsed}
      <ChevronDown />
    {:else}
      <ChevronUp />
    {/if}
  </Button>

  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 pr-8">
    <h2 class="text-sm font-medium">请求概览</h2>
    <span class="text-muted-foreground text-xs">
      {filtered ? "跟随当前筛选" : "全部已记录请求"}
    </span>
  </div>

  <!-- Headline figures: the four things an operator checks, in the order
       they are checked. Secondary numbers sit under each in muted ink. -->
  <div class="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-4">
    <div class="min-w-0">
      <div class="text-muted-foreground text-xs">请求数</div>
      <div class="text-lg leading-tight font-semibold tabular-nums" title={nf.format(total)}>
        <span class="lg:hidden">{compact.format(total)}</span>
        <span class="hidden lg:inline">{nf.format(total)}</span>
      </div>
      <div class="text-muted-foreground text-xs tabular-nums">
        {#if errors > 0}
          <span class="text-destructive font-medium">{errors} 失败 · {errorRate.toFixed(1)}%</span>
        {:else}
          无失败
        {/if}
      </div>
    </div>

    <div class="min-w-0">
      <div class="text-muted-foreground text-xs">生成速度 P50</div>
      <div class="text-lg leading-tight font-semibold tabular-nums">
        {#if hasSpeed}
          {(stats?.p50_tokens_per_second ?? 0).toFixed(1)}
          <span class="text-muted-foreground text-xs font-normal">tok/s</span>
        {:else}
          <span class="text-muted-foreground text-sm font-normal">暂无数据</span>
        {/if}
      </div>
      <div class="text-muted-foreground text-xs tabular-nums">
        {#if hasSpeed}
          <span title="总生成 tokens ÷ 总生成耗时；慢模型生成越多，权重越大">
            按 token 加权 {(stats?.avg_tokens_per_second ?? 0).toFixed(1)}
          </span>
        {:else}
          &nbsp;
        {/if}
      </div>
    </div>

    <div class="min-w-0">
      <div class="text-muted-foreground text-xs">首字延迟 P50</div>
      <div class="text-lg leading-tight font-semibold tabular-nums">
        {#if (stats?.p50_ttft_ms ?? 0) > 0}
          {nf.format(Math.round(stats?.p50_ttft_ms ?? 0))}
          <span class="text-muted-foreground text-xs font-normal">ms</span>
        {:else}
          <span class="text-muted-foreground text-sm font-normal">暂无数据</span>
        {/if}
      </div>
      <div class="text-muted-foreground text-xs tabular-nums">
        {#if (stats?.p50_ttft_ms ?? 0) > 0}
          不含排队与模型加载
        {:else}
          &nbsp;
        {/if}
      </div>
    </div>

    <div class="min-w-0">
      <div class="text-muted-foreground text-xs">已生成 tokens</div>
      <div class="text-lg leading-tight font-semibold tabular-nums" title={nf.format(stats?.total_output_tokens ?? 0)}>
        <span class="lg:hidden">{compact.format(stats?.total_output_tokens ?? 0)}</span>
        <span class="hidden lg:inline">{nf.format(stats?.total_output_tokens ?? 0)}</span>
      </div>
      <div class="text-muted-foreground text-xs tabular-nums">
        输入 {compact.format(stats?.total_input_tokens ?? 0)} · 缓存命中
        {compact.format(stats?.total_cache_tokens ?? 0)}
      </div>
    </div>
  </div>

  {#if estimated > 0}
    <p class="text-muted-foreground mt-2 text-xs">
      {estimated} 条（{estimatedShare}%）的速度由 llama-swap 按耗时推算（该上游未上报速度），其余为服务器实测。
    </p>
  {/if}

  {#if !$histogramCollapsed}
    <div class="mt-4 flex flex-col gap-6 border-t pt-3 sm:flex-row">
      <div class="w-full min-w-0 sm:w-1/2">
        <div class="mb-1 text-sm font-medium">提示词处理速度</div>
        {#if stats?.prompt_histogram}
          <TokenHistogram data={stats.prompt_histogram} unit="tok/s" />
        {:else}
          <div class="text-muted-foreground py-6 text-center text-sm">暂无提示词处理速度数据</div>
        {/if}
      </div>
      <div class="w-full min-w-0 sm:w-1/2">
        <div class="mb-1 text-sm font-medium">Token 生成速度</div>
        {#if stats?.gen_histogram}
          <TokenHistogram data={stats.gen_histogram} unit="tok/s" />
        {:else}
          <div class="text-muted-foreground py-6 text-center text-sm">暂无生成速度数据</div>
        {/if}
      </div>
    </div>
  {/if}
</Card.Root>

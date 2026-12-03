<script lang="ts">
  import type { ActivityStatsData } from "../lib/types";
  import { Activity, CircleAlert, Timer, Zap } from "@lucide/svelte";
  import { ErrorState, SkeletonStat, StatCard } from "./kit/index.js";

  interface Props {
    stats: ActivityStatsData | undefined;
    /** True while the very first load is in flight (no data yet). */
    loading?: boolean;
    /** Set when the latest stats fetch failed (shown only without data). */
    error?: Error;
    onretry?: () => void;
    /** True while the error filter is active, so the error-rate tile can say so. */
    errorFilterActive?: boolean;
    onclick?: () => void;
  }

  let { stats, loading = false, error, onretry, errorFilterActive = false, onclick }: Props = $props();

  const nf = new Intl.NumberFormat();
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

  const total = $derived(stats?.total_requests ?? 0);
  const errors = $derived(stats?.error_requests ?? 0);
  const errorRate = $derived(total > 0 ? (errors / total) * 100 : 0);
  const estimated = $derived(stats?.estimated_requests ?? 0);
  const estimatedShare = $derived(total > 0 ? Math.round((estimated / total) * 100) : 0);
  const hasSpeed = $derived((stats?.p50_tokens_per_second ?? 0) > 0);
  const hasTTFT = $derived((stats?.p50_ttft_ms ?? 0) > 0);

  function windowLabel(seconds: number): string {
    return seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} 分钟` : `${seconds} 秒`;
  }

  // The error-rate tile is clickable (5.5: it switches the page to
  // status=error); its tone tracks how bad the rate is.
  const errorTone = $derived(errorRate >= 5 ? "destructive" : errorRate > 0 ? "warning" : "success");
</script>

{#if !stats && loading}
  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {#each Array.from({ length: 4 }) as _, i (i)}
      <SkeletonStat />
    {/each}
  </div>
{:else if !stats && error}
  <ErrorState message="加载请求统计失败：{error.message}" {onretry} class="border-card rounded-xl border" />
{:else if stats}
  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
    <StatCard label="请求数" icon={Activity} value={nf.format(total)}>
      {#snippet hint()}
        {#if errors > 0}
          <span class="text-destructive-fg font-medium">{nf.format(errors)} 次失败 · {errorRate.toFixed(1)}%</span>
        {:else}
          <span class="text-success-fg">全部请求均正常响应</span>
        {/if}
      {/snippet}
    </StatCard>

    <StatCard
      label="错误率"
      icon={CircleAlert}
      tone={errorTone}
      value={errorRate.toFixed(1)}
      unit="%"
      onclick={onclick}
    >
      {#snippet hint()}
        {#if errorFilterActive}
          再次点击取消失败筛选
        {:else}
          {nf.format(errors)} 次失败 · 点击仅查看失败请求
        {/if}
      {/snippet}
    </StatCard>

    <StatCard label="P50 生成速度" icon={Zap} value={hasSpeed ? (stats?.p50_tokens_per_second ?? 0).toFixed(1) : "-"} unit={hasSpeed ? "tok/s" : undefined}>
      {#snippet hint()}
        <span title="累计输入 / 缓存命中的 Token 数">
          输入 {compact.format(stats?.total_input_tokens ?? 0)} · 缓存命中 {compact.format(stats?.total_cache_tokens ?? 0)}
        </span>
        <br />
        {#if hasSpeed}
          <span title="按 Token 加权平均生成速度">
            按 Token 加权 {(stats?.avg_tokens_per_second ?? 0).toFixed(1)} tok/s
          </span>
          · 累计输出 {compact.format(stats?.total_output_tokens ?? 0)} tokens
        {:else}
          等待产生流式输出 · 累计输出 {compact.format(stats?.total_output_tokens ?? 0)} tokens
        {/if}
        {#if stats?.window_seconds}
          <br />
          <span title="近一分钟内各请求的输出 Token 合计 ÷ 它们实际解码时间的并集；并发请求会累加，空闲时间不计入">
            并发解码 {(stats?.window_tokens_per_second ?? 0).toFixed(1)} tok/s（近 {windowLabel(stats.window_seconds)}）
          </span>
        {/if}
      {/snippet}
    </StatCard>

    <StatCard
      label="P50 首字延迟"
      icon={Timer}
      value={hasTTFT ? nf.format(Math.round(stats?.p50_ttft_ms ?? 0)) : "-"}
      unit={hasTTFT ? "ms" : undefined}
    >
      {#snippet hint()}
        {#if hasTTFT}
          已剔除排队与冷启动加载时间
        {:else}
          等待产生首字响应
        {/if}
      {/snippet}
    </StatCard>
  </div>

  {#if estimated > 0}
    <p class="text-muted-foreground text-xs">
      注：{nf.format(estimated)} 条记录（{estimatedShare}%）的速度由 llama-swap 根据耗时推算（上游未上报精确速度），其余均为模型服务实测值。
    </p>
  {/if}
{/if}

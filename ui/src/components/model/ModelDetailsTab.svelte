<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Model } from "../../lib/types";
  import { capabilityLabels } from "../../lib/capabilities";
  import { modelStatus } from "../../lib/status";
  import { KeyValueList, Tag, type KeyValueItem } from "../kit/index.js";
  import RelativeTime from "../shell/RelativeTime.svelte";
  import { profiles } from "../../stores/api";
  import { selectorStrategyLabel } from "../../lib/localize";

  interface Props {
    model: Model;
  }

  let { model }: Props = $props();

  const status = $derived(modelStatus(model));
  const capabilities = $derived(
    Object.entries(model.capabilities ?? {})
      .filter(([, enabled]) => enabled)
      .map(([key]) => capabilityLabels[key] ?? key),
  );
  const matchingProfiles = $derived(
    $profiles
      .filter((profile) =>
        Object.entries(profile.pins ?? {}).some(
          ([alias, target]) => alias === model.id || target === model.id,
        ),
      )
      .map((profile) => profile.id),
  );

  function valueOrDash(value: string | number | undefined): string {
    return value === undefined || value === "" ? "—" : String(value);
  }

  const items = $derived.by<KeyValueItem[]>(() => {
    const result: KeyValueItem[] = [
      { label: "模型 ID", value: model.id, mono: true, copy: model.id },
      { label: "运行状态", value: status.label },
      {
        label: "能力",
        value: capabilities.length
          ? (capabilitiesSnippet as Snippet)
          : "未上报模型能力信息",
      },
      {
        label: "上下文长度",
        value: model.context_length ? `${model.context_length.toLocaleString()} tokens` : "未上报",
      },
      { label: "端口", value: valueOrDash(model.port), mono: true },
      { label: "TTL", value: model.ttl ? `${model.ttl} s` : "0 s（不按空闲时间卸载）" },
      { label: "冷启动次数", value: String(model.cold_loads ?? 0) },
      {
        label: "最近冷启动耗时",
        value: model.last_load_ms ? `${(model.last_load_ms / 1000).toFixed(1)} s` : "—",
      },
      { label: "10 分钟内崩溃次数", value: String(model.crashes_10m ?? 0) },
      {
        label: "熔断状态",
        value: model.breaker_until
          ? (breakerSnippet as Snippet)
          : "未熔断",
      },
      {
        label: "最近加载时间",
        value: model.readySince ? (lastLoadSnippet as Snippet) : "尚未就绪",
      },
      {
        label: "别名",
        value: model.aliases?.length ? model.aliases.join(", ") : "无",
        mono: Boolean(model.aliases?.length),
        copy: model.aliases?.join(", "),
      },
      {
        label: model.peerID ? "所属节点" : "所属配置方案",
        value: model.peerID || (matchingProfiles.length ? matchingProfiles.join(", ") : "无"),
        mono: true,
      },
    ];

    if (model.playgroundType === "selector") {
      result.push(
        { label: "调度策略", value: selectorStrategyLabel(model.strategy) },
        {
          label: "目标模型",
          value: model.targets?.length ? model.targets.join(", ") : "未配置",
          mono: true,
        },
      );
      if (model.spillover) result.push({ label: "溢出阈值", value: String(model.spillover) });
      if (model.noEvict) result.push({ label: "驱逐策略", value: "禁止驱逐" });
    }
    if (model.start_error) result.push({ label: "启动错误", value: model.start_error });
    if (model.last_tps && model.last_tps > 0) {
      result.push({ label: "最近生成速度", value: `${model.last_tps.toFixed(1)} tok/s` });
    }
    if (model.last_prompt_tps && model.last_prompt_tps > 0) {
      result.push({ label: "最近预填充速度", value: `${model.last_prompt_tps.toFixed(1)} tok/s` });
    }
    result.push({ label: "描述", value: model.description || "无描述" });
    return result;
  });
</script>

{#snippet capabilitiesSnippet()}
  <span class="flex flex-wrap gap-1">
    {#each capabilities as capability (capability)}
      <Tag>{capability}</Tag>
    {/each}
  </span>
{/snippet}

{#snippet breakerSnippet()}
  <span class="flex flex-wrap items-center gap-2">
    <Tag>{model.breaker_until ? "熔断中" : "未熔断"}</Tag>
    {#if model.breaker_until}
      <span class="text-muted-foreground text-xs">
        截止 <RelativeTime ts={model.breaker_until} />
      </span>
    {/if}
  </span>
{/snippet}

{#snippet lastLoadSnippet()}
  <RelativeTime ts={model.readySince!} />
{/snippet}

<KeyValueList {items} columns={2} />

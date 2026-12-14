import { useCallback, useEffect, useState } from "react";
import { studioApi } from "@/lib/api";
import type {
  CatalogData,
  GatewayStatus,
  HistoryItem,
  PromptTemplate,
  WorkflowGuide,
  WorkflowPack,
} from "./studioTypes";

/** 拉取 Studio 所需的网关数据：状态 / 工作流包 / 目录 / 历史 / 模板 / 指南。 */
export function useStudioData() {
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  const [packs, setPacks] = useState<WorkflowPack[]>([]);
  const [packsLoading, setPacksLoading] = useState(true);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [guides, setGuides] = useState<Record<string, WorkflowGuide>>({});
  const [historyLoading, setHistoryLoading] = useState(false);

  const refreshStatus = useCallback(() => {
    studioApi
      .getStatus()
      .then((s) => setStatus(s as unknown as GatewayStatus))
      .catch(() => setStatus(null));
  }, []);

  const refreshHistory = useCallback(() => {
    setHistoryLoading(true);
    studioApi
      .getHistory(120)
      .then((r) => setHistory(((r.items ?? []) as unknown[]) as HistoryItem[]))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, []);

  useEffect(() => {
    refreshStatus();
    refreshHistory();
    studioApi.getCatalog().then((c) => setCatalog(c as unknown as CatalogData)).catch(() => {});
    studioApi
      .getWorkflowPacks()
      .then((r) => setPacks(((r.packs ?? []) as unknown[]) as WorkflowPack[]))
      .catch(() => setPacks([]))
      .finally(() => setPacksLoading(false));
    const t = window.setInterval(refreshStatus, 15000);
    return () => window.clearInterval(t);
  }, [refreshStatus, refreshHistory]);

  const loadTemplates = useCallback(() => {
    if (templates.length > 0) return;
    studioApi
      .getPromptTemplates()
      .then((r) => setTemplates(((r.templates ?? []) as unknown[]) as PromptTemplate[]))
      .catch(() => {});
  }, [templates.length]);

  const loadGuides = useCallback(() => {
    if (Object.keys(guides).length > 0) return;
    studioApi
      .getWorkflowGuides()
      .then((r) => setGuides(((r.guides ?? {}) as unknown) as Record<string, WorkflowGuide>))
      .catch(() => {});
  }, [guides]);

  return {
    status, packs, packsLoading, catalog, history, templates, guides, historyLoading,
    refreshStatus, refreshHistory, loadTemplates, loadGuides,
  };
}

import type { Model } from "../../lib/types";

export type ModelStatusFilter = "all" | "ready" | "stopped";

export function isModelStatusFilter(value: string | null): value is ModelStatusFilter {
  return value === "all" || value === "ready" || value === "stopped";
}

/** Client-side model search: every whitespace-separated term must match. */
export function matchesModelSearch(model: Model, query: string): boolean {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [model.id, model.name, model.description, model.peerID, ...(model.aliases ?? [])]
    .join(" ")
    .toLocaleLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function matchesModelStatus(model: Model, filter: ModelStatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "ready") return model.state === "ready";
  return model.state !== "ready";
}

export function filterModels(models: Model[], query: string, filter: ModelStatusFilter): Model[] {
  return models.filter(
    (model) => matchesModelSearch(model, query) && matchesModelStatus(model, filter),
  );
}

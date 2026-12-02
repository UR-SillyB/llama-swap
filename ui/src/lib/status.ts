// Single home for status → tone/label mappings (ui-redesign 3.4). Pages must
// not hand-roll these; kit badges and dots consume the Tone returned here.
import type { Model } from "./types";

/** Semantic tone for badges and dots; palette colours stay out of pages. */
export type Tone = "neutral" | "brand" | "success" | "warning" | "destructive" | "info";

export interface ModelStatusInfo {
  tone: Tone;
  label: string;
}

/**
 * HTTP status class → tone: 2xx success, 3xx info, 4xx warning,
 * 5xx destructive. Anything below 200 stays neutral.
 */
export function httpStatusTone(code: number): Tone {
  if (code >= 500) return "destructive";
  if (code >= 400) return "warning";
  if (code >= 300) return "info";
  if (code >= 200) return "success";
  return "neutral";
}

/** A breaker is only "tripped" while its deadline is in the future. */
function breakerActive(model: Model): boolean {
  if (!model.breaker_until) return false;
  const until = Date.parse(model.breaker_until);
  // Unparsable timestamps count as tripped: the server said it set one.
  return Number.isNaN(until) || until > Date.now();
}

/**
 * Model state → tone and Chinese label. A tripped breaker, a recorded start
 * error or a crashed state wins over the plain state; peer models always
 * report as 远端 regardless of their local state.
 */
export function modelStatus(model: Model): ModelStatusInfo {
  if (model.peerID) {
    return { tone: "info", label: "远端" };
  }
  if (breakerActive(model) || model.start_error || (model.state as string) === "error") {
    return { tone: "destructive", label: "故障" };
  }
  switch (model.state) {
    case "ready":
      return { tone: "success", label: "就绪" };
    case "starting": {
      if (model.loadingProgress !== undefined && model.loadingProgress !== null) {
        return { tone: "warning", label: `加载中 ${Math.round(model.loadingProgress * 100)}%` };
      }
      return { tone: "warning", label: "加载中" };
    }
    case "stopping":
      return { tone: "warning", label: "停止中" };
    default:
      // stopped / shutdown / unknown all mean "not loaded"
      return { tone: "neutral", label: "未加载" };
  }
}

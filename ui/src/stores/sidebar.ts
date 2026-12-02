import { persistentStore } from "./persistent";
import { SIDEBAR_WIDTH_DEFAULT_PX } from "$lib/components/ui/sidebar/constants.js";
import type { Model } from "../lib/types";

// Desktop sidebar expanded/collapsed state and its user-resized width (px).
export const sidebarOpen = persistentStore<boolean>("sidebar-open", true);
export const sidebarWidth = persistentStore<number>("sidebar-width", SIDEBAR_WIDTH_DEFAULT_PX);

// Recently visited model ids, most recent first, at most 5 (appendix B). The
// sidebar mixes these with pinned models via pinnedOrRecent().
export const recentModels = persistentStore<string[]>("sidebar-recent-models", []);

const MAX_RECENT_MODELS = 5;
const MAX_PINNED_OR_RECENT = 5;

// Obsolete keys of the old model tree (appendix B). The tree is gone; the
// keys are removed once at app start instead of being migrated.
const DEPRECATED_KEYS = ["models-menu-open", "peers-menu-open", "models-groups-collapsed"] as const;

/** One-time localStorage migration; call from App.svelte's onMount. */
export function removeDeprecatedSidebarKeys(): void {
	// Node (tests/SSR) has a non-functional localStorage placeholder whose
	// value is undefined; browsers always have the storage available.
	if (typeof localStorage === "undefined" || !localStorage) return;
	for (const key of DEPRECATED_KEYS) {
		try {
			localStorage.removeItem(key);
		} catch {
			// Storage unavailable (private mode etc); nothing to migrate anyway.
		}
	}
}

/** Move an id to the front of the recent list, deduped, capped at 5. */
export function pushRecentModel(id: string): void {
	if (!id) return;
	recentModels.update((ids) => [id, ...ids.filter((seen) => seen !== id)].slice(0, MAX_RECENT_MODELS));
}

/**
 * The sidebar's "已固定模型" entries: pinned models first (in $models order),
 * topped up with recently visited ones, at most 5 total. Ids without a
 * current Model record (unloaded/unlisted/recently removed) are skipped.
 */
export function pinnedOrRecent(models: Model[], recentIds: string[], max: number = MAX_PINNED_OR_RECENT): Model[] {
	const out: Model[] = [];
	const seen = new Set<string>();
	for (const model of models) {
		if (!model.pinned || seen.has(model.id)) continue;
		out.push(model);
		seen.add(model.id);
	}
	for (const id of recentIds) {
		if (out.length >= max) break;
		const model = models.find((m) => m.id === id);
		if (!model || seen.has(model.id)) continue;
		out.push(model);
		seen.add(model.id);
	}
	return out.slice(0, max);
}

// URL state helpers (ui-redesign 5.2): tag/filter state lives in the hash's
// querystring ($querystring) so views are deep-linkable and the browser back
// button works. Pages call setQuery() when their state changes - with the
// default `replace` so filters do not spam the history stack - and read the
// current value through readQuery()/routeQuery.
import { derived, get } from "svelte/store";
import type { Readable } from "svelte/store";
import { location, push, querystring, replace } from "svelte-spa-router";

/**
 * Merge a patch into a querystring: `null` deletes a key, everything else is
 * set. Pure helper so tests can exercise the URL building directly.
 */
export function mergeQuery(current: string, patch: Record<string, string | null>): URLSearchParams {
	const params = new URLSearchParams(current);
	for (const [key, value] of Object.entries(patch)) {
		if (value === null) params.delete(key);
		else params.set(key, value);
	}
	return params;
}

/** The current querystring as URLSearchParams; new object per change. */
export const routeQuery: Readable<URLSearchParams> = derived(
	querystring,
	($querystring) => new URLSearchParams($querystring ?? ""),
);

/** One-shot read of the querystring (no subscription). */
export function readQuery(): URLSearchParams {
	return new URLSearchParams(get(querystring) ?? "");
}

/** Value of a single query parameter, or null when absent. */
export function readQueryValue(name: string): string | null {
	return readQuery().get(name);
}

/**
 * Patch the querystring while keeping the current path and every parameter
 * not mentioned in `patch` (null deletes). Replaces the history entry by
 * default so filter/tab changes never pile up in the back stack; pass
 * `{ replace: false }` to push instead. No-op when nothing changes.
 */
export function setQuery(patch: Record<string, string | null>, opts: { replace?: boolean } = {}): void {
	const navigate = opts.replace === false ? push : replace;
	const current = get(querystring) ?? "";
	const next = mergeQuery(current, patch).toString();
	if (next === current) return;
	const path = get(location);
	void navigate(next ? `${path}?${next}` : path);
}

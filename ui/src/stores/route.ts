// Route history and scroll memory (ui-redesign 5.3/5.4). App.svelte calls
// noteRouteLoaded() from the Router's routeLoaded event; this module keeps the
// in-app back stack (max 20 entries), tells App whether a load was a history
// traversal (back/forward) or a fresh navigation, and remembers per-path
// scroll positions so back/forward restores them.
import { get, writable } from "svelte/store";
import type { Readable } from "svelte/store";
import { push } from "svelte-spa-router";
import { pushRecentModel } from "./sidebar";

// Keep the existing meaning: the location path the Router is currently
// showing ("/models/:id" resolved to its real location, no querystring).
export const currentRoute = writable("/");

export interface RouteHistoryEntry {
	path: string;
	query: string;
}

// Newest entry last; exposed as a Readable so consumers (tests) can inspect
// it without mutating it.
const MAX_HISTORY_ENTRIES = 20;
const routeHistoryStore = writable<RouteHistoryEntry[]>([]);
export const routeHistory: Readable<RouteHistoryEntry[]> = routeHistoryStore;

// Set synchronously by the popstate listener, consumed by the next
// noteRouteLoaded(). Back/forward fire popstate before hashchange, while
// push()/link-click navigations only change the hash - exactly the signal the
// spec asks for to keep traversals out of the app's own back stack.
let historyTraversal = false;
let popstateInstalled = false;

/** Marks the next route load as a back/forward traversal. Also the popstate handler. */
export function noteHistoryPop(): void {
	historyTraversal = true;
}

/** Install the popstate listener; call once from App.svelte's onMount. */
export function setupRouteHistory(): () => void {
	if (typeof window === "undefined") return () => {};
	if (!popstateInstalled) {
		popstateInstalled = true;
		window.addEventListener("popstate", noteHistoryPop);
	}
	return () => {
		window.removeEventListener("popstate", noteHistoryPop);
		popstateInstalled = false;
	};
}

function cap(entries: RouteHistoryEntry[]): RouteHistoryEntry[] {
	return entries.length > MAX_HISTORY_ENTRIES
		? entries.slice(entries.length - MAX_HISTORY_ENTRIES)
		: entries;
}

/**
 * Record a route load. Returns what App.svelte needs for scrolling: whether
 * this load came from back/forward (restore the saved scrollTop) and whether
 * the path changed (scroll to top; query-only changes must not scroll).
 */
export function noteRouteLoaded(
	location: string,
	query: string,
): { historyTraversal: boolean; newPath: boolean } {
	currentRoute.set(location);
	const isTraversal = historyTraversal;
	historyTraversal = false;

	const entries = get(routeHistory);
	const last = entries[entries.length - 1];
	const sameEntry = last !== undefined && last.path === location && last.query === query;
	let newPath = false;

	if (sameEntry) {
		// Query-only replace on the current page: nothing to record.
		return { historyTraversal: isTraversal, newPath };
	}

	newPath = !last || last.path !== location;
	if (isTraversal) {
		// A traversal moves through the browser's stack, so the entry we are
		// leaving is dropped; the destination is appended unless it already is
		// the entry before (plain back), keeping the trail duplicate-free.
		const leaving = entries.slice(0, -1);
		const previous = leaving[leaving.length - 1];
		const sameAsPrevious =
			previous !== undefined && previous.path === location && previous.query === query;
		routeHistoryStore.set(cap(sameAsPrevious ? leaving : [...leaving, { path: location, query }]));
	} else {
		routeHistoryStore.set(cap([...entries, { path: location, query }]));
	}
	return { historyTraversal: isTraversal, newPath };
}

/** True when the previous history entry is a different in-app route. */
export function canGoBack(): boolean {
	const entries = get(routeHistory);
	if (entries.length < 2) return false;
	const previous = entries[entries.length - 2];
	const current = entries[entries.length - 1];
	return previous.path !== current.path || previous.query !== current.query;
}

/**
 * BackButton behaviour: use the browser stack when we know there is an
 * in-app route behind us, otherwise jump to the given parent path (fresh
 * links, reloads, other tabs).
 */
export function goBack(fallback: string): void {
	if (typeof window !== "undefined" && canGoBack()) {
		window.history.back();
		return;
	}
	void push(fallback);
}

// ---------------------------------------------------------------------------
// Scroll memory: path -> scrollTop of <main>, recorded by App.svelte's passive
// scroll listener and consumed once by a back/forward navigation.
// ---------------------------------------------------------------------------

const MAX_SCROLL_ENTRIES = 50;
const scrollMemory = new Map<string, number>();

export function rememberScroll(path: string, top: number): void {
	scrollMemory.delete(path);
	scrollMemory.set(path, top);
	// Map iterates in insertion order, so the first key is the least recently
	// used - drop it once the table outgrows a sane bound.
	if (scrollMemory.size > MAX_SCROLL_ENTRIES) {
		const oldest = scrollMemory.keys().next().value;
		if (oldest !== undefined) scrollMemory.delete(oldest);
	}
}

/** Consume the remembered scrollTop for a path (one-shot restore). */
export function takeScroll(path: string): number | undefined {
	const top = scrollMemory.get(path);
	scrollMemory.delete(path);
	return top;
}

/**
 * Feed the sidebar's recent-models list; called when a model detail page is
 * opened (see stores/sidebar.ts for the storage rules).
 */
export function recordModelVisit(id: string): void {
	pushRecentModel(id);
}

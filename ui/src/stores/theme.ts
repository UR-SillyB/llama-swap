import { writable, derived } from "svelte/store";
import { persistentStore } from "./persistent";
import type { ScreenWidth } from "../lib/types";

export type ThemeMode = "light" | "dark" | "system";

// Named color palettes. Each theme is purely CSS: App.svelte scopes accent
// themes with [data-accent="..."] and classic themes with [data-theme="..."],
// see the matching blocks in index.css. Adding a new theme = add an entry
// here + the two CSS blocks.
export type ThemeName =
  | "default"
  | "ocean"
  | "violet"
  | "emerald"
  | "rose"
  | "amber"
  | "slate"
  | "sunset"
  | "terminal"
  | "mc"
  | "solarized";

// `kind` decides which attribute App.svelte sets: accent themes only re-tint
// the brand tokens on the default neutral palette, classic themes carry full
// [data-theme] palettes. `swatch` mirrors the --primary declared in
// index.css for that theme/mode (the settings page color chips read it;
// designTokens.test.ts keeps the two in sync).
export type ThemeEntry = {
  value: ThemeName;
  label: string;
  kind: "accent" | "classic";
  swatch: { light: string; dark: string };
};

export const themes: ThemeEntry[] = [
  // accent
  { value: "default", label: "默认", kind: "accent", swatch: { light: "#4F46E5", dark: "#818CF8" } },
  { value: "ocean", label: "海洋蓝", kind: "accent", swatch: { light: "#2563EB", dark: "#60A5FA" } },
  { value: "violet", label: "紫罗兰", kind: "accent", swatch: { light: "#7C3AED", dark: "#A78BFA" } },
  { value: "emerald", label: "翡翠绿", kind: "accent", swatch: { light: "#047857", dark: "#34D399" } },
  { value: "rose", label: "玫瑰红", kind: "accent", swatch: { light: "#E11D48", dark: "#FB7185" } },
  { value: "amber", label: "琥珀橙", kind: "accent", swatch: { light: "#D97706", dark: "#FBBF24" } },
  { value: "slate", label: "石板灰", kind: "accent", swatch: { light: "#475569", dark: "#94A3B8" } },
  { value: "sunset", label: "日落橙", kind: "accent", swatch: { light: "#C2410C", dark: "#FB923C" } },
  // classic
  { value: "terminal", label: "经典绿终端", kind: "classic", swatch: { light: "#168f3f", dark: "#00ff66" } },
  { value: "mc", label: "午夜指挥官", kind: "classic", swatch: { light: "#007a7a", dark: "#00aaaa" } },
  { value: "solarized", label: "经典护眼 (Solarized)", kind: "classic", swatch: { light: "#268bd2", dark: "#268bd2" } },
];

export const PORTAL_THEME_KEY = "llama-swap-portal-theme";

function readPortalTheme(): ThemeMode | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = localStorage.getItem(PORTAL_THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
}

function getInitialThemeMode(): ThemeMode {
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("theme");
      if (saved !== null) {
        const oldTheme = JSON.parse(saved);
        localStorage.removeItem("theme");
        return oldTheme ? "dark" : "light";
      }
    } catch (e) {
      console.error("Error parsing stored theme", e);
    }
  }
  return readPortalTheme() ?? "system";
}

// Persistent stores
export const themeMode = persistentStore<ThemeMode>("theme-mode", getInitialThemeMode());
export const themeName = persistentStore<ThemeName>("theme-name", "default");
export const appTitle = persistentStore<string>("app-title", "llama-swap");

const prefersDarkQuery = "(prefers-color-scheme: dark)";

function getSystemPrefersDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(prefersDarkQuery).matches
  );
}

// Internal store for the raw OS dark preference
const systemPrefersDark = writable(getSystemPrefersDark());

// Derived store for actual dark mode state
export const isDarkMode = derived(
  [themeMode, systemPrefersDark],
  ([$themeMode, $systemPrefersDark]) => {
    if ($themeMode === "system") return $systemPrefersDark;
    return $themeMode === "dark";
  }
);

// Non-persistent stores
export const screenWidth = writable<ScreenWidth>("md");
export const connectionState = writable<"connected" | "connecting" | "disconnected">("disconnected");

// Derived store for narrow screens
export const isNarrow = derived(screenWidth, ($screenWidth) => {
  return $screenWidth === "xs" || $screenWidth === "sm" || $screenWidth === "md";
});

// Function to toggle theme
export function toggleTheme(): void {
  themeMode.update((current) => {
    if (current === "system") return "light";
    if (current === "light") return "dark";
    return "system";
  });
}

/**
 * Keeps the portal's raw `llama-swap-portal-theme` value in step with the
 * console's resolved light/dark mode. The portal key is intentionally not
 * JSON-encoded: studio.html, MinerU and portal.html read it directly.
 */
export function initPortalThemeSync(): () => void {
  if (typeof window === "undefined") return () => {};

  const stop = isDarkMode.subscribe((dark) => {
    try {
      localStorage.setItem(PORTAL_THEME_KEY, dark ? "dark" : "light");
    } catch {
      // Storage can be unavailable; the in-memory stores still work.
    }
  });

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== PORTAL_THEME_KEY) return;
    if (event.newValue === "light" || event.newValue === "dark") {
      themeMode.set(event.newValue);
    }
  };
  window.addEventListener("storage", handleStorage);

  return () => {
    stop();
    window.removeEventListener("storage", handleStorage);
  };
}



// Function to check and update screen width
export function checkScreenWidth(): void {
  const innerWidth = window.innerWidth;
  let newWidth: ScreenWidth;

  if (innerWidth < 640) {
    newWidth = "xs";
  } else if (innerWidth < 768) {
    newWidth = "sm";
  } else if (innerWidth < 1024) {
    newWidth = "md";
  } else if (innerWidth < 1280) {
    newWidth = "lg";
  } else if (innerWidth < 1536) {
    newWidth = "xl";
  } else {
    newWidth = "2xl";
  }

  screenWidth.set(newWidth);
}

// Initialize screen width and set up resize listener
export function initScreenWidth(): () => void {
  checkScreenWidth();
  window.addEventListener("resize", checkScreenWidth);

  return () => {
    window.removeEventListener("resize", checkScreenWidth);
  };
}

// Initialize system theme listener
export function initSystemThemeListener(): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};

  const mediaQuery = window.matchMedia(prefersDarkQuery);
  systemPrefersDark.set(mediaQuery.matches);
  const handleChange = (e: MediaQueryListEvent) => {
    systemPrefersDark.set(e.matches);
  };

  mediaQuery.addEventListener("change", handleChange);
  return () => mediaQuery.removeEventListener("change", handleChange);
}

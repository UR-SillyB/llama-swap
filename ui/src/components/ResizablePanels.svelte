<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";

  interface Props {
    /** "horizontal" = side-by-side panes, "vertical" = stacked panes. */
    direction: "horizontal" | "vertical";
    storageKey: string;
    leftPanel: Snippet;
    rightPanel: Snippet;
    defaultSize?: number;
    minSize?: number;
  }

  let { direction, storageKey, leftPanel, rightPanel, defaultSize = 50, minSize = 5 }: Props = $props();

  let containerRef: HTMLDivElement;
  let isDragging = $state(false);
  // svelte-ignore state_referenced_locally
  let leftSize = $state(defaultSize);

  // Load saved size from localStorage
  onMount(() => {
    const saved = localStorage.getItem(`panel-size-${storageKey}`);
    if (saved) {
      const parsed = parseFloat(saved);
      if (!isNaN(parsed) && parsed >= minSize && parsed <= 100 - minSize) {
        leftSize = parsed;
      }
    }
  });

  function saveSize(): void {
    localStorage.setItem(`panel-size-${storageKey}`, String(leftSize));
  }

  function handleMouseDown(e: MouseEvent): void {
    e.preventDefault();
    isDragging = true;
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  }

  function handleTouchStart(_e: TouchEvent): void {
    isDragging = true;
    document.addEventListener("touchmove", handleTouchMove);
    document.addEventListener("touchend", handleTouchEnd);
  }

  function handleMouseMove(e: MouseEvent): void {
    if (!isDragging || !containerRef) return;
    updateSize(e.clientX, e.clientY);
  }

  function handleTouchMove(e: TouchEvent): void {
    if (!isDragging || !containerRef || e.touches.length === 0) return;
    updateSize(e.touches[0].clientX, e.touches[0].clientY);
  }

  function updateSize(clientX: number, clientY: number): void {
    const rect = containerRef.getBoundingClientRect();

    let newSize: number;
    if (direction === "horizontal") {
      newSize = ((clientX - rect.left) / rect.width) * 100;
    } else {
      newSize = ((clientY - rect.top) / rect.height) * 100;
    }

    // Clamp size
    newSize = Math.max(minSize, Math.min(100 - minSize, newSize));
    leftSize = newSize;
  }

  function handleMouseUp(): void {
    isDragging = false;
    saveSize();
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);
  }

  function handleTouchEnd(): void {
    isDragging = false;
    saveSize();
    document.removeEventListener("touchmove", handleTouchMove);
    document.removeEventListener("touchend", handleTouchEnd);
  }

  function resizeBy(delta: number): void {
    leftSize = Math.max(minSize, Math.min(100 - minSize, leftSize + delta));
    saveSize();
  }

  function handleKeyDown(e: KeyboardEvent): void {
    // Side-by-side panes resize with ←/→, stacked panes with ↑/↓; 5% steps.
    if (direction === "horizontal" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      resizeBy(e.key === "ArrowLeft" ? -5 : 5);
    } else if (direction === "vertical" && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      resizeBy(e.key === "ArrowUp" ? -5 : 5);
    }
  }

  let containerClass = $derived(direction === "horizontal" ? "flex-row" : "flex-col");

  let handleClass = $derived(
    direction === "horizontal"
      ? "w-1.5 cursor-col-resize hover:w-2"
      : "h-1.5 w-full cursor-row-resize hover:h-2",
  );

  let handleLabel = $derived(
    direction === "horizontal" ? "调整左右面板大小" : "调整上下面板大小",
  );

  // ARIA orientation describes the separator itself: a vertical bar between
  // side-by-side panes, a horizontal bar between stacked panes.
  let handleOrientation = $derived<"horizontal" | "vertical">(
    direction === "horizontal" ? "vertical" : "horizontal",
  );

  let leftStyle = $derived(
    direction === "horizontal"
      ? `width: ${leftSize}%; min-width: ${minSize}%`
      : `height: ${leftSize}%; min-height: ${minSize}%`
  );

  let rightStyle = $derived(
    direction === "horizontal"
      ? `width: ${100 - leftSize}%; min-width: ${minSize}%`
      : `height: ${100 - leftSize}%; min-height: ${minSize}%`
  );
</script>

<div bind:this={containerRef} class="flex {containerClass} h-full w-full gap-1.5">
  <div style={leftStyle} class="overflow-hidden">
    {@render leftPanel()}
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    role="separator"
    tabindex="0"
    class="{handleClass} shrink-0 rounded-full bg-border transition-[width,height,background-color] hover:bg-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    onmousedown={handleMouseDown}
    ontouchstart={handleTouchStart}
    onkeydown={handleKeyDown}
    aria-label={handleLabel}
    aria-orientation={handleOrientation}
    aria-valuenow={Math.round(leftSize)}
    aria-valuemin={minSize}
    aria-valuemax={100 - minSize}
    aria-valuetext={`${Math.round(leftSize)}%`}
  ></div>

  <div style={rightStyle} class="overflow-hidden">
    {@render rightPanel()}
  </div>
</div>

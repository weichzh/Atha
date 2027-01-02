<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    value,
    min,
    max,
    step = 1,
    label,
    valuetext,
    thumbText = "",
    startText = "",
    endText = "",
    startAriaLabel,
    endAriaLabel,
    onStartTap,
    onEndTap,
    detents = 0,
    disabled = false,
    onPreview,
    onCommit,
    start,
    end,
  }: {
    value: number;
    min: number;
    max: number;
    step?: number;
    label: string;
    valuetext?: string;
    thumbText?: string;
    startText?: string;
    endText?: string;
    startAriaLabel?: string;
    endAriaLabel?: string;
    onStartTap?: () => void;
    onEndTap?: () => void;
    detents?: number;
    disabled?: boolean;
    onPreview?: (next: number) => void;
    onCommit: (next: number) => void;
    start?: Snippet;
    end?: Snippet;
  } = $props();

  let trackEl: HTMLDivElement | undefined = $state();
  let dragging = $state(false);
  let draftValue = $state<number | null>(null);
  let activePointerId: number | null = null;
  let startX = 0;

  const current = $derived(draftValue ?? value);
  const span = $derived(Math.max(1e-6, max - min));
  const ratio = $derived(Math.max(0, Math.min(1, (current - min) / span)));
  const detentPositions = $derived(
    detents > 1 ? Array.from({ length: detents }, (_, i) => i / (detents - 1)) : [],
  );

  function snap(raw: number): number {
    const clamped = Math.max(min, Math.min(max, raw));
    const steps = Math.round((clamped - min) / step);
    return Math.max(min, Math.min(max, Number((min + steps * step).toFixed(6))));
  }

  function valueFromClientX(clientX: number): number {
    if (!trackEl) return current;
    const rect = trackEl.getBoundingClientRect();
    const usable = Math.max(1, rect.width - 42);
    const local = clientX - rect.left - 21;
    return snap(min + Math.max(0, Math.min(1, local / usable)) * span);
  }

  function handlePointerDown(event: PointerEvent) {
    event.stopPropagation();
    if (disabled || !event.isPrimary) return;
    if ((event.target as Element | null)?.closest(".edge-btn")) return;
    activePointerId = event.pointerId;
    startX = event.clientX;
    dragging = false;
    trackEl?.setPointerCapture?.(event.pointerId);
    const next = valueFromClientX(event.clientX);
    draftValue = next;
    onPreview?.(next);
  }

  function handlePointerMove(event: PointerEvent) {
    if (activePointerId !== event.pointerId || disabled) return;
    event.stopPropagation();
    if (!dragging && Math.abs(event.clientX - startX) >= 3) dragging = true;
    const next = valueFromClientX(event.clientX);
    if (next !== draftValue) {
      draftValue = next;
      onPreview?.(next);
    }
  }

  function finishPointer(event: PointerEvent, commit: boolean) {
    if (activePointerId !== event.pointerId) return;
    event.stopPropagation();
    trackEl?.releasePointerCapture?.(event.pointerId);
    const finalValue = draftValue;
    activePointerId = null;
    dragging = false;
    draftValue = null;
    if (commit && finalValue !== null && finalValue !== value) {
      onCommit(finalValue);
    } else if (finalValue !== null) {
      onPreview?.(value);
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (disabled) return;
    let next: number | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = snap(value - step);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") next = snap(value + step);
    else if (event.key === "Home") next = min;
    else if (event.key === "End") next = max;
    if (next === null) return;
    event.preventDefault();
    if (next !== value) onCommit(next);
  }
</script>

<div class="capsule" class:dragging class:disabled style:--ratio={ratio}>
  <div
    bind:this={trackEl}
    class="track"
    role="slider"
    tabindex={disabled ? -1 : 0}
    aria-label={label}
    aria-valuemin={min}
    aria-valuemax={max}
    aria-valuenow={current}
    aria-valuetext={valuetext ?? String(current)}
    aria-disabled={disabled}
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={event => finishPointer(event, true)}
    onpointercancel={event => finishPointer(event, false)}
    onkeydown={handleKeydown}
  >
    <span class="fill" aria-hidden="true"></span>
    {#if detentPositions.length}
      <span class="detents" aria-hidden="true">
        {#each detentPositions as pos}
          <i style:--pos={pos}></i>
        {/each}
      </span>
    {/if}

    {#if onStartTap}
      <button
        type="button"
        class="edge edge-btn start"
        class:dim={ratio < 0.05}
        aria-label={startAriaLabel}
        disabled={disabled || value <= min}
        onpointerdown={event => event.stopPropagation()}
        onclick={onStartTap}
      >
        {#if start}{@render start()}{:else}<span class="glyph-sm">{startText}</span>{/if}
      </button>
    {:else if start || startText}
      <span class="edge start" class:dim={ratio < 0.12} aria-hidden="true">
        {#if start}{@render start()}{:else}<span class="edge-label">{startText}</span>{/if}
      </span>
    {/if}

    {#if onEndTap}
      <button
        type="button"
        class="edge edge-btn end"
        class:dim={ratio > 0.95}
        aria-label={endAriaLabel}
        disabled={disabled || value >= max}
        onpointerdown={event => event.stopPropagation()}
        onclick={onEndTap}
      >
        {#if end}{@render end()}{:else}<span class="glyph-lg">{endText}</span>{/if}
      </button>
    {:else if end || endText}
      <span class="edge end" class:dim={ratio > 0.88} aria-hidden="true">
        {#if end}{@render end()}{:else}<span class="edge-label">{endText}</span>{/if}
      </span>
    {/if}

    <span class="thumb" aria-hidden="true">
      {#if thumbText}<span>{thumbText}</span>{/if}
    </span>
  </div>
</div>

<style>
  .capsule {
    --ease: var(--motion-ease-out);
    width: 100%;
    min-width: 0;
  }
  .capsule.disabled { opacity: 0.5; }
  .track {
    position: relative;
    height: 42px;
    border-radius: 999px;
    background: var(--control-track);
    touch-action: none;
    overflow: hidden;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
  }
  .track:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .fill {
    position: absolute;
    inset-block: 0;
    left: 0;
    width: calc(21px + (100% - 42px) * var(--ratio));
    border-radius: 999px 0 0 999px;
    background: var(--control-fill);
    pointer-events: none;
    transition: width var(--motion-base) var(--ease);
  }
  .detents {
    position: absolute;
    inset-block: 0;
    left: 21px;
    right: 21px;
    pointer-events: none;
  }
  .detents i {
    position: absolute;
    top: 50%;
    left: calc(var(--pos) * 100%);
    width: 3px;
    height: 3px;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    background: color-mix(in srgb, var(--ink) 18%, transparent);
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 36px;
    color: color-mix(in srgb, var(--ink) 62%, transparent);
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease), color var(--motion-base) var(--ease);
  }
  .edge.start { left: 2px; }
  .edge.end { right: 2px; }
  .edge.dim { opacity: 0.14; }
  .edge-btn {
    pointer-events: auto;
    min-height: 42px;
    border-radius: 999px;
    background: transparent;
    color: color-mix(in srgb, var(--ink) 72%, transparent);
    cursor: pointer;
    border: 0;
    padding: 0;
    transition: background var(--motion-fast) var(--motion-ease-std), color var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--ease);
  }
  .edge-btn:active {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: var(--ink);
    transform: scale(var(--motion-press-icon));
  }
  .edge-btn:disabled { opacity: 0.3; cursor: default; }
  .glyph-sm { font-size: 13px; font-weight: 500; line-height: 1; }
  .glyph-lg { font-size: 18px; font-weight: 500; line-height: 1; }
  .edge-label { font-size: 11.5px; line-height: 1; }
  .thumb {
    position: absolute;
    top: 4px;
    left: calc(4px + (100% - 42px) * var(--ratio));
    z-index: 3;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--thumb-bg);
    color: var(--thumb-ink);
    box-shadow: var(--thumb-shadow, 0 2px 6px rgba(0, 0, 0, 0.14), 0 0 1px rgba(0, 0, 0, 0.08));
    font-size: 11px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    pointer-events: none;
    transform: scale(1);
    transition: left var(--motion-base) var(--ease), transform var(--motion-base) var(--ease), box-shadow var(--motion-base) var(--ease);
  }
  .thumb span { line-height: 1; white-space: nowrap; }
  .dragging .fill,
  .dragging .thumb {
    transition: none;
  }
  .dragging .thumb {
    transform: scale(1.07);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18), 0 0 1px rgba(0, 0, 0, 0.1);
  }
  @media (prefers-reduced-motion: reduce) {
    .fill, .thumb, .edge, .edge-btn { transition: none; }
    .dragging .thumb, .edge-btn:active { transform: none; }
  }
</style>

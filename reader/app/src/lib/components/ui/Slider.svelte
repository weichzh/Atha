<!-- Adapted from shadcn-svelte Maia Slider (MIT); see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import { Slider as SliderPrimitive } from "bits-ui";

  let { id, label, unit, value, min, max, step, onCommit }: {
    id: string;
    label: string;
    unit: string;
    value: number;
    min: number;
    max: number;
    step: number;
    onCommit: (value: number) => boolean;
  } = $props();

  let draft = $state(0);
  let instance = $state(0);
  let activePointer: number | null = null;
  $effect.pre(() => { draft = value; });

  function startPointer(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.button !== 0) return;
    if (activePointer !== null || !event.isPrimary) {
      event.stopPropagation();
      return;
    }
    activePointer = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function endPointer(event: PointerEvent) {
    if (event.pointerId === activePointer) activePointer = null;
  }

  function cancelPointer(event: PointerEvent) {
    if (event.pointerId !== activePointer) return;
    activePointer = null;
    draft = value;
    // Bits UI can commit on pointerleave and retains its active drag after
    // pointercancel. End that instance without persisting the preview.
    instance += 1;
  }

  function commit(next: number) {
    if (activePointer !== null) return;
    if (next !== value && !onCommit(next)) draft = value;
  }
</script>

<div class="range-field">
  <div class="range-head">
    <span id={`${id}-label`}>{label}</span>
    <span class="range-value tabular" aria-hidden="true">{draft}{unit}</span>
  </div>
  {#key instance}
    <SliderPrimitive.Root type="single" bind:value={draft} {min} {max} {step}
      data-slot="slider" class="slider-control" onValueCommit={commit}
      onpointerdown={startPointer} onpointerup={endPointer}
      onpointercancel={cancelPointer} onlostpointercapture={cancelPointer}>
      {#snippet children({ thumbItems })}
        <span data-slot="slider-track" class="slider-track">
          <SliderPrimitive.Range data-slot="slider-range" class="slider-range" />
        </span>
        {#each thumbItems as thumb (thumb.index)}
          <SliderPrimitive.Thumb {id} index={thumb.index} data-slot="slider-thumb" class="slider-thumb"
            aria-labelledby={`${id}-label`} aria-valuetext={`${draft}${unit}`} />
        {/each}
      {/snippet}
    </SliderPrimitive.Root>
  {/key}
</div>

<style>
  .range-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-block-size: 26px;
    font-size: 14px;
    font-weight: 600;
  }

  .range-value {
    padding: 3px 8px;
    border-radius: var(--radius-xs);
    background: var(--bg-well);
    color: var(--ink-secondary);
    font-size: 13px;
  }

  :global(.slider-control[data-slot="slider"]) {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    min-block-size: 44px;
    border-radius: var(--radius-sm);
    touch-action: none;
    user-select: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  :global(.slider-control[data-slot="slider"]:has([data-slot="slider-thumb"]:focus-visible)) {
    background: var(--focus-fill);
  }

  .slider-track {
    position: relative;
    flex: 1;
    block-size: 8px;
    margin-inline: 8px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--bg-well-active);
  }

  .slider-track :global(.slider-range) {
    position: absolute;
    block-size: 100%;
    border-radius: inherit;
    background: var(--accent);
  }

  :global(.slider-control > .slider-thumb) {
    display: grid;
    place-items: center;
    inline-size: 26px;
    block-size: 30px;
    border-radius: var(--radius-xs);
    --control-focus-fill: var(--focus-fill);
  }

  :global(.slider-control > .slider-thumb)::after {
    content: "";
    inline-size: 20px;
    block-size: 20px;
    border-radius: var(--radius-pill);
    background: var(--accent);
    box-shadow: var(--shadow-sm);
  }

  @media (forced-colors: active) {
    .slider-track { forced-color-adjust: none; background: ButtonFace; }
    .slider-track :global(.slider-range),
    :global(.slider-control > .slider-thumb)::after {
      forced-color-adjust: none;
      background: Highlight;
    }
    :global(.slider-control[data-slot="slider"]:has([data-slot="slider-thumb"]:focus-visible)) {
      forced-color-adjust: none;
      background: Highlight;
    }
    :global(.slider-control > .slider-thumb:focus-visible)::after { background: HighlightText; }
  }
</style>

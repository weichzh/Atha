<!-- Adapted from shadcn-svelte Maia Radio Group and Item (MIT); see THIRD_PARTY_NOTICES.md. -->
<script lang="ts" generics="Value extends string">
  import { RadioGroup as RadioGroupPrimitive } from "bits-ui";

  let { label, value, options, onCommit }: {
    label: string;
    value: Value;
    options: readonly { value: Value; label: string }[];
    onCommit: (value: Value) => boolean;
  } = $props();

  const uid = $props.id();
  let selected = $state("");
  $effect.pre(() => { selected = value; });

  function commit(next: string) {
    const option = options.find((option) => option.value === next);
    if (option && !onCommit(option.value)) selected = value;
  }
</script>

<div>
  <div id={`${uid}-label`} class="group-label">{label}</div>
  <RadioGroupPrimitive.Root data-slot="radio-group" class="segmented-radio" orientation="horizontal"
    bind:value={selected} onValueChange={commit} aria-labelledby={`${uid}-label`}>
    {#each options as option (option.value)}
      <RadioGroupPrimitive.Item value={option.value} data-slot="radio-group-item" class="segment">
        {#snippet children({ checked })}
          <span>{option.label}</span>
          {#if checked}<span data-slot="radio-group-indicator" class="segment-indicator" aria-hidden="true"></span>{/if}
        {/snippet}
      </RadioGroupPrimitive.Item>
    {/each}
  </RadioGroupPrimitive.Root>
</div>

<style>
  .group-label {
    margin-block-end: 8px;
    font-size: 14px;
    font-weight: 600;
  }

  :global(.segmented-radio[data-slot="radio-group"]) {
    display: flex;
    gap: 4px;
    padding: 4px;
    border-radius: var(--radius-sm);
    background: var(--bg-well);
  }

  :global(.segmented-radio > .segment) {
    position: relative;
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: 44px;
    padding: 7px 5px 11px;
    border: 0;
    border-radius: var(--radius-xs);
    color: var(--ink-secondary);
    font-size: 13px;
    line-height: 1.35;
    text-align: center;
    -webkit-tap-highlight-color: transparent;
  }

  @media (hover: hover) {
    :global(.segmented-radio > .segment:not([data-state="checked"]):hover) {
      background: var(--bg-well-hover);
      color: var(--ink-primary);
    }
  }

  :global(.segmented-radio > .segment[data-state="checked"]) {
    background: var(--bg-pill-active);
    color: var(--accent);
    font-weight: 600;
    box-shadow: var(--shadow-xs);
  }

  .segment-indicator {
    position: absolute;
    inset-block-end: 5px;
    inset-inline: 0;
    inline-size: 10px;
    block-size: 3px;
    margin-inline: auto;
    border-radius: var(--radius-pill);
    background: currentColor;
  }

  @media (forced-colors: active) {
    .segment-indicator { forced-color-adjust: none; background: ButtonText; }
    :global(.segment:focus-visible) .segment-indicator { background: HighlightText; }
  }
</style>

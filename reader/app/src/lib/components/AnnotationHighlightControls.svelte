<script lang="ts">
  import FluentIcon from "./ui/FluentIcon.svelte";
  import { uiPrefs } from "../data/ui-prefs.svelte.ts";
  import { ANNOTATION_HIGHLIGHT_PALETTE as palette } from "../engine/annotation-highlight-style.ts";

  const id = $props.id();
  const colors = [
    { value: "yellow", label: "暖黄" },
    { value: "teal", label: "青绿" },
    { value: "blue", label: "蓝色" },
  ] as const;
  const strengths = [
    { value: "soft", label: "柔和" },
    { value: "clear", label: "清晰" },
  ] as const;

  let saveError = $state(false);
  const color = $derived(uiPrefs.state.annotationHighlightColor);
  const strength = $derived(uiPrefs.state.annotationHighlightStrength);

  function select(event: MouseEvent, patch: Parameters<typeof uiPrefs.setAnnotationHighlight>[0]) {
    saveError = !uiPrefs.setAnnotationHighlight(patch);
    if (saveError) event.preventDefault(); // Restore the previously checked native radio.
  }
</script>

{#snippet option(name: string, label: string, checked: boolean, day: string, night: string, choose: (event: MouseEvent) => void)}
  <label class="highlight-choice">
    <input type="radio" {name} {checked} onclick={choose} />
    <span class="choice-face">
      <mark style:--highlight-day={day} style:--highlight-night={night}>{label}</mark>
      <span class="choice-check" aria-hidden="true"><FluentIcon name="checkmark" size={13} /></span>
    </span>
  </label>
{/snippet}

<section class="highlight-controls" aria-labelledby={`${id}-title`}>
  <h3 id={`${id}-title`}>标注高亮</h3>
  <div class="highlight-rows">
    <fieldset class="highlight-options">
      <legend class="visually-hidden">标注高亮颜色</legend>
      {#each colors as item (item.value)}
        {@const [day, night] = palette[item.value][strength]}
        {@render option(`${id}-color`, item.label, color === item.value, day, night,
          (event) => select(event, { annotationHighlightColor: item.value }))}
      {/each}
    </fieldset>
    <fieldset class="highlight-options">
      <legend class="visually-hidden">标注高亮清晰程度</legend>
      {#each strengths as item (item.value)}
        {@const [day, night] = palette[color][item.value]}
        {@render option(`${id}-strength`, item.label, strength === item.value, day, night,
          (event) => select(event, { annotationHighlightStrength: item.value }))}
      {/each}
    </fieldset>
  </div>
  {#if saveError}
    <p class="highlight-error" role="alert">未能保存高亮样式，仍使用原样式。请重试。</p>
  {/if}
</section>

<style>
  .highlight-controls {
    grid-column: 1 / -1;
    display: grid;
    gap: 6px;
  }

  .highlight-rows {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
  }

  h3 {
    margin: 0 0 4px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-primary);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .highlight-options {
    display: flex;
    gap: 6px;
    min-inline-size: 0;
    padding: 0;
    margin: 0;
    border: 0;
  }

  .highlight-choice {
    display: grid;
    position: relative;
    min-inline-size: 58px;
  }

  .highlight-choice input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  .choice-face {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-block-size: 44px;
    padding: 4px 5px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    color: var(--ink-primary);
    font-size: 13px;
  }

  .highlight-choice:hover .choice-face {
    background: var(--bg-well-hover);
  }

  input:checked + .choice-face {
    background: var(--accent-soft);
  }

  input:focus-visible + .choice-face {
    background: var(--bg-well-active);
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
  }

  mark {
    --highlight-sample: var(--highlight-day);
    color: inherit;
    background:
      linear-gradient(var(--highlight-sample), var(--highlight-sample)),
      var(--opening-canvas);
    padding-inline: 2px;
  }

  :global(.reader-root[data-app-theme="dark"]) mark {
    --highlight-sample: var(--highlight-night);
  }

  .choice-check {
    display: flex;
    visibility: hidden;
  }

  input:checked + .choice-face .choice-check {
    visibility: visible;
  }

  .highlight-error {
    margin: 0;
    font-size: 13px;
    color: var(--ink-primary);
  }
</style>

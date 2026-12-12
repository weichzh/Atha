<script lang="ts">
  import RadioChoice from "./ui/RadioChoice.svelte";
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

  function select(patch: Parameters<typeof uiPrefs.setAnnotationHighlight>[0]) {
    saveError = !uiPrefs.setAnnotationHighlight(patch);
    return !saveError;
  }
</script>

<section class="highlight-controls" aria-labelledby={`${id}-title`}>
  <h3 id={`${id}-title`}>标注高亮</h3>
  <div class="highlight-rows">
    <fieldset class="highlight-options">
      <legend class="visually-hidden">标注高亮颜色</legend>
      {#each colors as item (item.value)}
        {@const [day, night] = palette[item.value][strength]}
        <RadioChoice name={`${id}-color`} value={item.value} label={item.label}
          checked={color === item.value} choose={() => select({ annotationHighlightColor: item.value })}>
          <mark style:--highlight-day={day} style:--highlight-night={night}>{item.label}</mark>
        </RadioChoice>
      {/each}
    </fieldset>
    <fieldset class="highlight-options">
      <legend class="visually-hidden">标注高亮清晰程度</legend>
      {#each strengths as item (item.value)}
        {@const [day, night] = palette[color][item.value]}
        <RadioChoice name={`${id}-strength`} value={item.value} label={item.label}
          checked={strength === item.value} choose={() => select({ annotationHighlightStrength: item.value })}>
          <mark style:--highlight-day={day} style:--highlight-night={night}>{item.label}</mark>
        </RadioChoice>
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
    flex-wrap: wrap;
    min-inline-size: 0;
    padding: 0;
    margin: 0;
    border: 0;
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

  .highlight-error {
    margin: 0;
    font-size: 13px;
    color: var(--ink-primary);
  }
</style>

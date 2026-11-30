<!-- Adapted from shadcn-svelte Maia Button, secondary button branch (MIT); see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";

  let { class: className = "", type = "button", children, ...props }: HTMLButtonAttributes = $props();
</script>

<button data-slot="button" class={`ui-secondary-button ${className}`} {type} {...props}>
  {@render children?.()}
</button>

<style>
  .ui-secondary-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    flex: none;
    min-block-size: 44px;
    padding: 0 13px;
    border: 0;
    border-radius: var(--radius-xs);
    background: var(--bg-well);
    color: var(--ink-primary);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }

  @media (hover: hover) {
    .ui-secondary-button:hover:not(:disabled) { background: var(--bg-well-hover); }
  }
</style>

<script lang="ts">
  import type { ComponentProps } from "svelte";
  import Icon from "../../shared/components/Icon.svelte";

  let { name, label, onclick }: {
    name: ComponentProps<typeof Icon>["name"]; label: string; onclick: () => void;
  } = $props();
</script>

<button type="button" class="no-ripple" aria-label={label} {onclick}><Icon {name} /></button>

<style>
  button {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--f7-navbar-link-height);
    height: var(--f7-navbar-link-height);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    -webkit-tap-highlight-color: transparent;
    transition: background-color var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  button:active, button:global(.active-state) {
    background-color: rgb(24 62 50 / 12%);
    transform: scale(var(--motion-press-icon));
    transition-duration: 0ms, var(--motion-fast);
  }
  @media (prefers-reduced-motion: reduce) {
    button { transition: background-color var(--motion-fast) var(--motion-ease-std); }
    button:active, button:global(.active-state) { transform: none; transition-duration: 0ms; }
  }
</style>

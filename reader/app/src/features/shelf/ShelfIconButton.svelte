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
    transition: background-color 140ms;
  }
  button:active, button:global(.active-state) {
    background-color: rgb(24 62 50 / 12%);
    transition-duration: 0ms;
  }
</style>

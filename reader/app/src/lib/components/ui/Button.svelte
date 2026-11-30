<script lang="ts">
  import { bindNativeAttributes } from "./native-attributes.ts";
  import { onMount, type Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import createButton from "material/components/button";
  import createIconButton from "material/components/icon-button";
  import createFab from "material/components/fab";
  import "material/styles/button";
  import "material/styles/icon-button";
  import "material/styles/fab";

  // Keep a real light-DOM button for forms, focus return, and native bridge probes.
  // Material owns all parts and interaction feedback; the snippet is Atha's label.
  let { children, class: className, kind = "button", variant,
    tone = "default", button = $bindable(), ...attributes }: HTMLButtonAttributes & {
    children?: Snippet;
    kind?: "button" | "icon" | "fab";
    variant?: "text" | "tonal" | "filled" | "outlined" | "standard";
    tone?: "default" | "error";
    button?: HTMLButtonElement;
  } = $props();

  let control = $state<ReturnType<typeof createButton> | ReturnType<typeof createIconButton> | ReturnType<typeof createFab>>();
  let host: HTMLSpanElement;
  let content: HTMLSpanElement;

  onMount(() => {
    const label = attributes["aria-label"] ?? "";
    const component = kind === "fab"
      ? createFab({ ariaLabel: label, icon: "<span></span>" })
      : kind === "icon"
        ? createIconButton({ ariaLabel: label, variant: variant ?? "standard", icon: "<span></span>" })
        : createButton({ variant: variant ?? "text", text: content });
    if (kind !== "button") component.icon.getElement()?.replaceChildren(content);
    component.element.classList.add("atha-material-action");
    host.append(component.element);
    control = component;
    button = component.element;
    return () => {
      button = undefined;
      component.destroy();
    };
  });

  $effect(() => {
    if (control && variant && "setVariant" in control && kind !== "fab") control.setVariant(variant);
  });

  $effect(() => {
    if (!button) return;
    const node = button;
    const classes = typeof className === "string" ? className.split(/\s+/).filter(Boolean) : [];
    node.classList.add(...classes);
    return () => node.classList.remove(...classes);
  });

  $effect(() => {
    if (!button) return;
    const node = button;
    if (tone === "error") {
      node.style.setProperty("--mtrl-sys-color-primary", "var(--mtrl-sys-color-error)");
      node.style.setProperty("--mtrl-sys-color-on-primary", "var(--mtrl-sys-color-on-error)");
    } else {
      node.style.removeProperty("--mtrl-sys-color-primary");
      node.style.removeProperty("--mtrl-sys-color-on-primary");
    }
  });

  $effect(() => { if (button) return bindNativeAttributes(button, attributes); });
</script>

<span class="mount" bind:this={host}>
  <span class="content" bind:this={content}>{@render children?.()}</span>
</span>

<style>
  .mount,
  .content { display: contents; }
  :global(.atha-material-action:not(.mtrl-fab)) { min-block-size: 44px; }
  :global(.atha-material-action.mtrl-icon-button) { min-inline-size: 44px; }
</style>

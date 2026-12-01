<script lang="ts">
  import { bindNativeAttributes } from "./native-attributes.ts";
  import { onMount } from "svelte";
  import type { HTMLInputAttributes } from "svelte/elements";
  import createTextField, { type TextFieldComponent } from "material/components/text-field";
  import "material/styles/text-field";

  let { input = $bindable(), value = $bindable(""), type = "text", leadingIcon, ...attributes }: HTMLInputAttributes & {
    input?: HTMLInputElement;
    leadingIcon?: string;
  } = $props();

  let field = $state<TextFieldComponent>();
  let host: HTMLSpanElement;
  let composing = false;
  onMount(() => {
    const component = createTextField({ type: type === "search" ? "search" : "text", variant: "outlined", leadingIcon });
    const native = component.input as HTMLInputElement;
    component.element.style.inlineSize = "100%";
    host.append(component.element);
    input = native;
    field = component;
    const startComposition = () => { composing = true; };
    const endComposition = () => { composing = false; value = native.value; };
    const read = () => { value = native.value; };
    native.addEventListener("compositionstart", startComposition);
    native.addEventListener("compositionend", endComposition);
    native.addEventListener("input", read);
    return () => {
      input = undefined;
      component.destroy();
    };
  });

  $effect(() => {
    const next = value == null ? "" : String(value);
    if (field && !composing && field.input.value !== next) field.setValue(next);
  });

  $effect(() => { if (input) return bindNativeAttributes(input, attributes); });
</script>

<span class="field-mount" bind:this={host}></span>

<style>
  .field-mount { display: block; flex: 1; min-width: 0; }
</style>

<script lang="ts">
  import { onMount } from "svelte";
  import type { HTMLTextareaAttributes } from "svelte/elements";
  import { bindNativeAttributes } from "./native-attributes.ts";
  import createTextField, { type TextFieldComponent } from "material/components/text-field";
  import "material/styles/text-field";

  let { label, value = $bindable(""), rows, placeholder, name, class: className, ...attributes }:
    Omit<HTMLTextareaAttributes, "value" | "class"> & { label: string; value: string; rows: number; class?: string } = $props();
  let host: HTMLDivElement;
  let field = $state<TextFieldComponent>();
  onMount(() => {
    const instance = createTextField({ type: "multiline", label, value, name: name ?? undefined, placeholder: placeholder ?? undefined });
    const input = instance.input as HTMLTextAreaElement;
    input.rows = rows;
    if (className) input.classList.add(className);
    instance.element.style.inlineSize = "100%";
    input.addEventListener("input", () => { value = input.value; });
    host.append(instance.element);
    field = instance;
    return () => instance.destroy();
  });
  $effect(() => { if (field && field.input.value !== value) field.setValue(value); });
  $effect(() => { if (field) return bindNativeAttributes(field.input, attributes); });
</script>

<div bind:this={host}></div>

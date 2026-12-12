<script lang="ts" generics="Value extends string">
  import { onMount } from "svelte";
  import createSelect, { type SelectComponent } from "material/components/select";
  import "material/styles/text-field";
  import "material/styles/select";
  import "material/styles/menu";
  import { registerBackHandler } from "../../data/back-stack.ts";

  let { label, value, options, disabled = false, select }: {
    label: string;
    value: Value;
    options: readonly { value: Value; label: string }[];
    disabled?: boolean;
    select: (value: Value) => void;
  } = $props();
  let host: HTMLDivElement;
  let control = $state<SelectComponent>();
  let dismiss: (() => void) | undefined;
  const choices = $derived(options.map(({ value, label }) => ({ id: value, text: label })));

  onMount(() => {
    const component = createSelect({
      ariaLabel: label, variant: "outlined", options: choices, value, disabled, layer: "top",
      density: "compact",
      on: {
        change: ({ value: id }) => {
          const option = options.find(({ value }) => value === id);
          if (option) select(option.value);
        },
        open: () => {
          dismiss?.();
          dismiss = registerBackHandler((source) => {
            if (source !== "back") return false;
            component.close();
            return true;
          });
        },
        close: () => { dismiss?.(); dismiss = undefined; },
      },
    });
    component.element.style.inlineSize = "100%";
    // Clicks on the accessible readonly combobox bubble to Material's field.
    // Keep the input itself hit-testable for accessibility actions.
    component.textField.input.style.pointerEvents = "auto";
    host.append(component.element);
    control = component;
    return () => {
      dismiss?.();
      component.destroy();
    };
  });

  $effect(() => { control?.setOptions(choices); });
  $effect(() => { if (control?.getValue() !== value) control?.setValue(value); });
  $effect(() => { if (disabled) control?.disable(); else control?.enable(); });
</script>

<div class="field" bind:this={host}></div>

<style>
  .field { min-inline-size: 0; }
  .field :global(.mtrl-text-field__field) { min-block-size: 44px; }
</style>

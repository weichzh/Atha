<script lang="ts">
  import { onMount } from "svelte";
  import createCheckbox, { type CheckboxComponent } from "material/components/checkbox";
  import "material/styles/checkbox";

  let { id, label, checked, disabled = false, change }: {
    id: string; label: string; checked: boolean; disabled?: boolean; change: () => void;
  } = $props();

  let host: HTMLSpanElement;
  let control = $state<CheckboxComponent>();
  onMount(() => {
    const instance = createCheckbox({ checked, disabled, ariaLabel: label, controlLabelOnly: true });
    instance.input.id = id;
    instance.on("change", () => change());
    host.append(instance.element);
    control = instance;
    return () => instance.destroy();
  });
  $effect(() => {
    if (!control) return;
    control.input.setAttribute("aria-label", label);
    if (control.isChecked() !== checked) control.setValue(checked);
    if (control.isDisabled() !== disabled) {
      if (disabled) control.disable();
      else control.enable();
    }
  });
</script>

<span class="mount" bind:this={host}></span>

<style>
  .mount { display: contents; }
</style>

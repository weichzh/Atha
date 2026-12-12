<script lang="ts">
  import { onMount } from "svelte";
  import { createInputChip, type ChipComponent } from "material/components/chips";
  import "material/styles/chips";

  let { label, removeLabel, remove }: { label: string; removeLabel: string; remove: () => void } = $props();
  let mount: HTMLSpanElement;
  let chip = $state<ChipComponent>();
  onMount(() => {
    const instance = createInputChip({ label, removeLabel, onRemove: () => remove() });
    mount.append(instance.element);
    chip = instance;
    return () => instance.destroy();
  });
  $effect(() => { if (chip?.getLabel() !== label) chip?.setLabel(label); });
</script>

<span class="mount" bind:this={mount}></span>

<style>
  .mount { display: contents; }
</style>

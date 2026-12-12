<script lang="ts" generics="Value extends string">
  import { Radios, Radio } from "material/svelte";

  let { label, value, options, onCommit, direction = "horizontal" }: {
    label: string;
    direction?: "vertical" | "horizontal";
    value: Value;
    options: readonly { value: Value; label: string }[];
    onCommit: (value: Value) => boolean;
  } = $props();

  function commit(event: CustomEvent<{ value: string | null }>) {
    const option = options.find(({ value }) => value === event.detail.value);
    if (option && !onCommit(option.value)) {
      // The Material adapter reads the host value after this callback, so restore
      // the control itself before it publishes a rejected native radio selection.
      (event.currentTarget as HTMLElement & { value: string }).value = value;
    }
  }
</script>

<div>
  <div class="group-label">{label}</div>
  <Radios aria-label={label} {direction} {value} onchange={commit}>
    {#each options as option (option.value)}
      <Radio {...option} />
    {/each}
  </Radios>
</div>

<style>
  .group-label {
    margin-block-end: 4px;
    font-size: 14px;
    font-weight: 600;
  }
</style>

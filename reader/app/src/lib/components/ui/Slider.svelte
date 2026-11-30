<script lang="ts">
  import { untrack } from "svelte";
  import createSlider, { type SliderComponent, type SliderEvent } from "material/components/slider";
  import "material/styles/slider";

  let { id, label, unit, value, min, max, step, onCommit, onInput,
    readout = true }: {
    id?: string;
    label: string;
    unit: string;
    value: number;
    min: number;
    max: number;
    step: number;
    onCommit?: (value: number) => boolean | void;
    onInput?: (value: number) => void;
    readout?: boolean;
  } = $props();

  let host: HTMLDivElement;
  let slider = $state<SliderComponent>();
  let draft = $state(0);
  const format = (next: number) => `${Number(next.toFixed(6))}${unit}`;
  function restore(component: SliderComponent) {
    draft = value;
    component.setValue(value, false);
  }

  function change(event: SliderEvent) {
    const { value: raw, originalEvent, slider } = event;
    // Upstream 3.16.17 ends a cancelled touch using the same "change"
    // notification as touchend. Only an actual release or key can commit.
    if (originalEvent?.type === "touchcancel" || onCommit?.(Number(raw.toFixed(6))) === false) restore(slider);
  }

  let epoch = $state(0);
  $effect(() => {
    epoch;
    const initial = untrack(() => ({ min, max, step, value, readout, label }));
    const component = createSlider({
      min: initial.min, max: initial.max, step: initial.step, value: initial.value,
      snapToSteps: true, showValue: !initial.readout,
      ariaLabel: initial.label, controlLabelOnly: true, valueFormatter: format,
      on: {
        input: ({ value }) => {
          draft = Number(value.toFixed(6));
          onInput?.(draft);
        },
        change,
      },
    });
    draft = initial.value;
    const handle = component.element.querySelector<HTMLElement>("[role=slider]");
    if (handle && id) handle.id = id;
    host.append(component.element);
    slider = component;
    // Mouse drags in the library use document-level mouse events. A platform
    // pointercancel preceding those events must also release the drag.
    const cancel = () => {
      if (!component.element.isConnected) return;
      const focus = document.activeElement === handle;
      epoch += 1;
      if (focus && id) requestAnimationFrame(() => document.getElementById(id)?.focus());
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerType !== "touch" && component.element.contains(event.target as Node)) cancel();
    };
    host.addEventListener("pointercancel", onPointerCancel);
    return () => {
      host.removeEventListener("pointercancel", onPointerCancel);
      component.destroy();
      slider = undefined;
    };
  });

  $effect(() => {
    const committed = value;
    if (slider && untrack(() => draft) !== committed) {
      draft = committed;
      slider.setValue(committed, false);
    }
  });
</script>

{#if readout}
  <div class="range-head">
    <span>{label}</span>
    <span class="tabular" aria-hidden="true">{format(draft)}</span>
  </div>
{/if}
<div bind:this={host}></div>

<style>
  .range-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-block-size: 26px;
    font-size: 14px;
  }
</style>

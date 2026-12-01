<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import createRadios, { type RadiosComponent } from "material/components/radios";
  import "material/styles/radios";

  let { name, value, label, checked, disabled = false, choose, children, class: className }: {
    name: string;
    value: string;
    label: string;
    checked: boolean;
    disabled?: boolean;
    choose: () => void | boolean | Promise<void | boolean>;
    children: Snippet;
    class?: string;
  } = $props();

  let mount: HTMLSpanElement;
  let content: HTMLSpanElement;
  let control = $state<RadiosComponent>();
  onMount(() => {
    const instance = createRadios({ name, options: [{ value, label }] });
    const item = instance.radios[0]!;
    const changed = async () => {
      if (!item.input.checked || await choose() !== false) return;
      // Native radio selection happens before change. Restore the authored
      // value if the application rejects a save, including keyboard changes.
      for (const input of item.input.ownerDocument.getElementsByName(item.input.name)) {
        if (input instanceof HTMLInputElement && input.type === "radio" && input.hasAttribute("data-atha-radio-checked")) {
          input.checked = input.dataset.athaRadioChecked === "true";
        }
      }
    };
    item.input.addEventListener("change", changed);
    if (className) item.label.classList.add(className);
    item.label.querySelector(".mtrl-radios__text")?.replaceChildren(content);
    mount.append(instance.element);
    control = instance;
    return () => {
      item.input.removeEventListener("change", changed);
      instance.destroy();
    };
  });

  $effect(() => {
    const item = control?.radios[0];
    if (!control || !item) return;
    item.input.setAttribute("aria-label", label);
    item.input.dataset.athaRadioChecked = String(checked);
    item.input.checked = checked;
    if (disabled !== control.isDisabled()) {
      if (disabled) control.disable();
      else control.enable();
    }
  });
</script>

<span class="mount" bind:this={mount}>
  <span class="content" bind:this={content}>{@render children()}</span>
</span>

<style>
  .mount { display: contents; }
  .content { display: contents; }
</style>

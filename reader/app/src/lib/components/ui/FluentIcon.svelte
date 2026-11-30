<script lang="ts">
  import { fluentIcons, type FluentIconName } from "../../icons/catalog.ts";

  let { name, size = 20, class: className, "aria-label": label }: {
    name: FluentIconName;
    size?: number | string;
    class?: string;
    "aria-label"?: string;
  } = $props();

  const designSize = $derived(fluentIcons[name].size);
</script>

<svg class={className} data-icon={name} width={size} height={size}
  viewBox={`0 0 ${designSize} ${designSize}`} fill="currentColor"
  role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
  <use href={`#atha-fluent-${name}`} />
</svg>

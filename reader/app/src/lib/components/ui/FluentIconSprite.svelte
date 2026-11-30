<script lang="ts">
  import { fluentIcons } from "../../icons/catalog.ts";
</script>

<svg width="0" height="0" aria-hidden="true" class="fluent-icon-sprite">
  <defs>
    {#each Object.entries(fluentIcons) as [name, asset] (name)}
      <symbol id={`atha-fluent-${name}`} viewBox={`0 0 ${asset.size} ${asset.size}`} fill="currentColor">
        {#each asset.paths as path}
          <path {...path} />
        {/each}
      </symbol>
    {/each}
  </defs>
</svg>

<style>
  .fluent-icon-sprite {
    position: absolute;
    pointer-events: none;
  }
</style>

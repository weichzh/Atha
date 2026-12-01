<script lang="ts">
  import Overlay from "./ui/Overlay.svelte";
  import type { LightboxPayload } from "../types.ts";

  interface Props {
    payload: LightboxPayload | null;
    colorScheme: "light" | "dark";
    onClose: () => void;
  }

  let { payload, colorScheme, onClose }: Props = $props();
</script>

{#if payload}
  <Overlay bind:open={() => payload !== null, (open) => { if (!open) onClose(); }}
    label={payload.title} headline={payload.title} class="atha-lightbox" size="fullwidth"
    dialogCloseLabel="关闭大图">
    <div class="lightbox-stage" style:color-scheme={colorScheme}>
      {@html payload.html}
    </div>
  </Overlay>
{/if}

<style>
  .lightbox-stage {
    overflow: auto;
    display: flex;
    justify-content: center;
  }

  .lightbox-stage :global(svg),
  .lightbox-stage :global(img) {
    max-width: 100%;
    height: auto;
  }

  .lightbox-stage :global(table) {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }

  .lightbox-stage :global(th),
  .lightbox-stage :global(td) {
    padding: 10px 14px;
    text-align: left;
  }

  .lightbox-stage :global(thead th) {
    background: var(--bg-well);
    font-weight: 600;
  }

  .lightbox-stage :global(tbody tr:nth-child(even)) {
    background: var(--bg-well);
  }

  .lightbox-stage :global(pre) {
    width: 100%;
    margin: 0;
    padding: 18px 20px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    font-family: var(--font-mono);
    font-size: 13.5px;
    line-height: 1.65;
    overflow-x: auto;
  }
</style>

<script lang="ts">
  import Overlay from "./ui/Overlay.svelte";
  import MaterialButton from "./ui/Button.svelte";

  let {
    open = $bindable(false),
    title,
    description,
    confirmLabel = "确认",
    cancelLabel = "取消",
    destructive = false,
    onConfirm,
    onCancel,
  }: {
    open: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
    onConfirm: () => void | Promise<void>;
    onCancel?: () => void;
  } = $props();

  let busy = $state(false);
  let cancelButton = $state<HTMLButtonElement>();
  let confirmed = false;

  async function handleConfirm() {
    if (busy) return;
    busy = true;
    try {
      await onConfirm();
      confirmed = true;
      open = false;
    } finally {
      busy = false;
    }
  }

  function afterClose() {
    if (!confirmed) onCancel?.();
    confirmed = false;
  }
</script>

<Overlay bind:open label={title} headline={title} class="confirm-dialog" role="alertdialog" size="small"
  modalClose={false} canDismiss={() => !busy} closed={afterClose} initialFocus={() => cancelButton}>
  <p class="confirm-desc">{description}</p>
  <div class="confirm-actions">
    <MaterialButton variant="text" bind:button={cancelButton} disabled={busy} onclick={() => (open = false)}>
      {cancelLabel}
    </MaterialButton>
    <MaterialButton variant="filled" tone={destructive ? "error" : "default"} onclick={handleConfirm} disabled={busy}>
      {busy ? "处理中…" : confirmLabel}
    </MaterialButton>
  </div>
</Overlay>

<style>
  .confirm-desc { margin: 0; }
  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-block-start: 24px;
  }
</style>

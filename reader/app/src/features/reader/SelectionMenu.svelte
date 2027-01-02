<script lang="ts">
  import { fade, scale } from "svelte/transition";
  import { motion } from "../../shared/motion.ts";
  import type { SelectionDraft } from "../../lib/data/note-drafts.ts";
  import type { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import type { RootIndexEntry } from "../../messages.ts";

  let {
    engine,
    rect,
    stored = null,
    onCompose,
    onOpenConversation,
    onDismissStored,
  }: {
    engine: ReaderEngine;
    rect: DOMRect;
    stored?: { root: RootIndexEntry; rect: DOMRect } | null;
    onCompose?: (draft: SelectionDraft) => void;
    onOpenConversation?: (conversationId: string, autoFocus: boolean) => void;
    onDismissStored?: () => void;
  } = $props();

  let busy = $state(false);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    try {
      await action();
    } finally {
      busy = false;
    }
  }

  function highlight() {
    return run(async () => {
      await engine.createHighlightFromSelection();
    });
  }

  function compose() {
    return run(async () => {
      const draft = await engine.captureSelectionDraft();
      if (!draft) {
        engine.showToast("请重新选择正文");
        return;
      }
      engine.clearSelection();
      onCompose?.(draft);
    });
  }

  function copyNew() {
    return run(async () => {
      try {
        const copied = await engine.copySelection();
        engine.showToast(copied ? "已复制" : "请重新选择正文");
      } catch {
        engine.showToast("复制失败，请重试");
      }
    });
  }

  function copyStored() {
    if (!stored) return;
    const text = stored.root.selectedText;
    return run(async () => {
      try {
        const copied = await engine.copyText(text);
        engine.showToast(copied ? "已复制" : "无可复制内容");
      } catch {
        engine.showToast("复制失败，请重试");
      }
      onDismissStored?.();
    });
  }

  function removeStored() {
    if (!stored) return;
    const rootId = stored.root.id;
    return run(async () => {
      const removed = await engine.deleteRootNote(rootId);
      if (removed) onDismissStored?.();
    });
  }

  function dismissStored() {
    if (busy) return;
    onDismissStored?.();
  }
</script>

{#if stored}
  <button
    type="button"
    class="highlight-dismiss"
    aria-label="关闭标注菜单"
    tabindex="-1"
    onclick={dismissStored}
  ></button>
  <div
    role="group"
    aria-label="标注操作"
    class="selection-menu stored"
    style:--center={rect.left + rect.width / 2 + "px"}
    style:--above={rect.top - 56 + "px"}
    style:--below={rect.bottom + 14 + "px"}
    class:below={rect.top < 110}
    in:scale={motion.floatingIn()}
    out:fade={motion.floatingOut()}
  >
    <button
      type="button"
      class="primary"
      disabled={busy}
      onclick={() => onOpenConversation?.(stored.root.conversationId, true)}
    >写笔记</button>
    <button type="button" disabled={busy} onclick={copyStored}>复制</button>
    <button type="button" class="danger" disabled={busy} onclick={removeStored}>删除</button>
  </div>
{:else}
  <div
    role="group"
    aria-label="正文选区"
    class="selection-menu"
    style:--center={rect.left + rect.width / 2 + "px"}
    style:--above={rect.top - 56 + "px"}
    style:--below={rect.bottom + 18 + "px"}
    class:below={rect.top < 110}
    in:scale={motion.floatingIn()}
    out:fade={motion.floatingOut()}
  >
    <button type="button" onmousedown={event => event.preventDefault()} disabled={busy} onclick={highlight}>划线</button>
    <button type="button" class="primary" onmousedown={event => event.preventDefault()} disabled={busy} onclick={compose}>笔记</button>
    <button type="button" onmousedown={event => event.preventDefault()} disabled={busy} onclick={copyNew}>复制</button>
  </div>
{/if}

<style>
  .highlight-dismiss {
    position: fixed;
    inset: 0;
    z-index: 4;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: default;
  }
  .highlight-dismiss:active { background: transparent; }
  .selection-menu {
    --menu-w: 198px;
    --menu-bg: #1f2e29;
    --menu-ink: #f7f5ef;
    --menu-rule: rgba(247, 245, 239, 0.14);
    --menu-accent: #9fd8c4;
    --menu-danger: #f5b3a8;
    position: fixed;
    z-index: 5;
    left: clamp(8px, calc(var(--center) - var(--menu-w) / 2), calc(100% - var(--menu-w) - 8px));
    top: clamp(calc(var(--safe-area-top, var(--top)) + 4px), var(--above), calc(100% - var(--safe-area-bottom, var(--bottom)) - 52px));
    display: flex;
    width: var(--menu-w);
    background: var(--menu-bg);
    color: var(--menu-ink);
    border-radius: 22px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24), 0 0 0 1px rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  .selection-menu.stored { --menu-w: 204px; }
  :global(.reading-view.dark) .selection-menu {
    --menu-bg: #2f3330;
    --menu-ink: #f6f3e9;
    --menu-rule: rgba(246, 243, 233, 0.14);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .below {
    top: clamp(calc(var(--safe-area-top, var(--top)) + 4px), var(--below), calc(100% - var(--safe-area-bottom, var(--bottom)) - 52px));
  }
  .selection-menu button {
    flex: 1 0 auto;
    min-width: 62px;
    min-height: 44px;
    padding-inline: 12px;
    color: inherit;
    font-size: 14px;
    font-weight: 500;
    white-space: nowrap;
    transition: background var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  .selection-menu button + button {
    border-inline-start: 1px solid var(--menu-rule);
  }
  .selection-menu button.primary { color: var(--menu-accent); }
  .selection-menu button.danger { color: var(--menu-danger); }
  .selection-menu button:active { background: rgba(255, 255, 255, 0.14); transform: scale(var(--motion-press-control)); }
  .selection-menu button:disabled { opacity: 0.48; }
  @media (prefers-reduced-motion: reduce) {
    .selection-menu button { transition: background var(--motion-fast) var(--motion-ease-std); }
    .selection-menu button:active { transform: none; }
  }
</style>

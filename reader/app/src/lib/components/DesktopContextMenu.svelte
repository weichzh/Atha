<script lang="ts">
  import AnchoredMenu from "./ui/AnchoredMenu.svelte";
  import { editMenuFor, type DesktopMenuItem } from "../data/desktop-edit-menu.ts";

  let open = $state(false);
  let point = $state({ x: 0, y: 0 });
  let anchor = $state<HTMLSpanElement | null>(null);
  let anchorHost: HTMLDivElement;
  let items = $state.raw<DesktopMenuItem[]>([]);
  let message = $state("");
  let restoreFocus: () => void = () => {};
  let messageTimer: ReturnType<typeof setTimeout>;

  function openAt(event: MouseEvent | KeyboardEvent, target: HTMLElement, actions: DesktopMenuItem[], restore: () => void) {
    event.preventDefault();
    if (event instanceof KeyboardEvent || (event.clientX === 0 && event.clientY === 0)) {
      const rect = target.getBoundingClientRect();
      point = { x: Math.max(0, rect.left + 8), y: Math.min(window.innerHeight, rect.bottom) };
    } else {
      point = { x: event.clientX, y: event.clientY };
    }
    items = actions;
    if (anchor) (target.closest<HTMLElement>("dialog[open], [role=dialog], [role=alertdialog]") ?? anchorHost).append(anchor);
    restoreFocus = restore;
    open = true;
  }

  export function show(event: MouseEvent | KeyboardEvent, actions: DesktopMenuItem[]) {
    const trigger = event.currentTarget as HTMLElement;
    openAt(event, trigger, actions, () => {
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    });
  }

  function maybeShowEditor(event: MouseEvent | KeyboardEvent) {
    const edit = editMenuFor(event.target);
    if (!edit) return false;
    openAt(event, edit.editor, edit.items, edit.restore);
    return true;
  }

  function handleContextMenu(event: MouseEvent) {
    if (event.defaultPrevented) return; // The book card or reader already owns this target.
    if (!maybeShowEditor(event)) {
      event.preventDefault();
      open = false;
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented ||
      !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) return;
    maybeShowEditor(event);
  }

  async function select(item: DesktopMenuItem) {
    restoreFocus();
    try {
      await item.select();
    } catch {
      clearTimeout(messageTimer);
      message = `未能${item.label}，请重试`;
      messageTimer = setTimeout(() => { message = ""; }, 3000);
    }
  }

  $effect(() => () => clearTimeout(messageTimer));
</script>

<svelte:window oncontextmenu={handleContextMenu} onkeydown={handleKeydown} />

<div class="anchor-host" bind:this={anchorHost}>
  <span class="menu-anchor" aria-hidden="true" bind:this={anchor} style:left={`${point.x}px`} style:top={`${point.y}px`}></span>
</div>
<AnchoredMenu {anchor} manual bind:open label="快捷操作" class="desktop-context-menu" position="bottom-start"
  items={items.flatMap((item, index) => [
    ...(item.separate ? [{ type: "divider" as const }] : []),
    { id: String(index), text: item.label, disabled: item.disabled },
  ])}
  select={(id) => { const item = items[Number(id)]; if (item) void select(item); }}
  closed={(event) => {
    if (event instanceof KeyboardEvent) restoreFocus();
    if (anchor) anchorHost.append(anchor);
  }} />

<div class="menu-status" role="status">{message}</div>

<style>
  .menu-anchor {
    position: fixed;
    width: 1px;
    height: 1px;
    pointer-events: none;
  }

  .anchor-host { display: contents; }

  .menu-status:not(:empty) {
    position: fixed;
    z-index: 201;
    inset-inline: max(1rem, env(safe-area-inset-left)) max(1rem, env(safe-area-inset-right));
    inset-block-end: 2rem;
    justify-self: center;
    width: fit-content;
    padding: 0.625rem 0.875rem;
    border-radius: 10px;
    background: var(--bg-surface);
    color: var(--ink-primary);
    box-shadow: var(--shadow-popover);
    pointer-events: none;
  }
</style>

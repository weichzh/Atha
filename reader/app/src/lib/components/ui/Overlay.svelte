<script lang="ts">
  import { onDestroy, untrack, type Snippet } from "svelte";
  import createDialog, { type DialogComponent } from "material/components/dialog";
  import createBottomSheet, { type BottomSheetComponent } from "material/components/bottom-sheet";
  import createSideSheet, { type SideSheetComponent, type SideSheetPosition } from "material/components/side-sheet";
  import "material/styles/side-sheet";
  import "material/styles/dialog";
  import "material/styles/bottom-sheet";
  import { registerBackHandler } from "../../data/back-stack.ts";

  let {
    open = $bindable(false), label, headline, role = "dialog", size = "medium",
    mobileSheet = false, side, modalClose = true, dialogCloseLabel, focusCloseAction = false, canDismiss, closed, initialFocus, focusPanel = false,
    class: className, children,
  }: {
    open: boolean;
    label: string;
    headline?: string;
    role?: "dialog" | "alertdialog";
    size?: "small" | "medium" | "large" | "fullwidth";
    mobileSheet?: boolean;
    side?: SideSheetPosition;
    modalClose?: boolean;
    dialogCloseLabel?: string;
    focusCloseAction?: boolean;
    canDismiss?: () => boolean;
    closed?: () => void;
    focusPanel?: boolean;
    initialFocus?: () => HTMLElement | null | undefined;
    class?: string;
    children: Snippet;
  } = $props();

  let host: HTMLDivElement;
  let content: HTMLDivElement;
  let surface = $state<DialogComponent | BottomSheetComponent | SideSheetComponent>();
  let width = $state(window.innerWidth);
  const sheet = $derived(mobileSheet && width <= 640);

  function mountSurface() {
    const notifyClose = () => {
      if (open) open = false;
      closed?.();
    };
    // Keep overlays in the component's DOM/theme. The native top layer
    // handles clipping/inertness without moving theme or form ancestry.
    if (sheet) {
      const instance = createBottomSheet({
        variant: "modal", container: host, layer: "top", content,
        title: headline, ariaLabel: label, class: className,
        dragHandle: true, closeOnScrimClick: modalClose, closeOnEscape: false,
        on: { close: notifyClose },
      });
      const handle = instance.element.querySelector("button");
      const nameHandle = () => handle?.setAttribute("aria-label",
        instance.getState() === "expanded" ? "关闭面板" : "展开面板");
      instance.on("stateChange", nameHandle);
      nameHandle();
      return instance;
    }
    if (side) {
      const instance = createSideSheet({
        position: side, width: 400, variant: "modal", container: host, layer: "top", content,
        title: headline, ariaLabel: label, class: className,
        closeOnScrimClick: modalClose, closeOnEscape: false, on: { close: notifyClose },
      });
      instance.element.querySelector("button")?.setAttribute("aria-label", dialogCloseLabel ?? "关闭");
      return instance;
    }
    const instance = createDialog({
      container: host, layer: "top", ariaLabel: label, role, size,
      title: headline, class: className, autofocus: !focusPanel, closeOnOverlayClick: modalClose, closeOnEscape: false,
      // Use the stock size that keeps the established 44px touch target.
      buttons: dialogCloseLabel ? [{
        text: dialogCloseLabel, size: "m", autofocus: focusCloseAction,
        attributes: { ariaLabel: dialogCloseLabel },
      }] : undefined,
      on: {
        beforeclose: (event) => { if (open && canDismiss?.() === false) event.preventDefault?.(); },
        close: notifyClose,
      },
    });
    instance.getContentElement()?.append(content);
    if (focusPanel) {
      content.tabIndex = -1;
      content.setAttribute("autofocus", "");
    }
    return instance;
  }

  // Mount the panel only while needed; the factory owns the native focus trap,
  // default close animation and restoration to the originally focused control.
  onDestroy(() => { surface?.destroy(); });

  $effect(() => {
    const visible = open;
    untrack(() => {
      if (!visible) {
        surface?.close();
        return;
      }
      if (surface?.isOpen()) return;
      if (surface) {
        host.append(content);
        surface.destroy();
      }
      surface = mountSurface();
      if ("expand" in surface) surface.expand();
      else {
        surface.open();
        if (focusPanel) content.focus({ preventScroll: true });
      }
      initialFocus?.()?.focus({ preventScroll: true });
    });
  });

  $effect(() => {
    if (!surface || !open) return;
    surface.element.setAttribute("aria-label", label);
    if (headline && ("getTitle" in surface ? surface.getTitle() !== headline : false)) surface.setTitle(headline);
  });

  $effect(() => {
    if (!open || !surface) return;
    return registerBackHandler(() => {
      if (canDismiss?.() === false) return true;
      open = false;
      return true;
    });
  });
</script>

<svelte:window bind:innerWidth={width} />
<div class="mount" bind:this={host}>
  <div class="overlay-body" bind:this={content}>
    {#if open}{@render children()}{/if}
  </div>
</div>

<style>
  .mount { display: contents; }
  .overlay-body { min-width: 0; }
</style>

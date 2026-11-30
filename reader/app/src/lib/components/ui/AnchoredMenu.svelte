<script lang="ts">
  import { untrack } from "svelte";
  import createMenu, { type MenuComponent, type MenuContent, type MenuPosition } from "material/components/menu";
  import "material/styles/menu";
  import { registerBackHandler } from "../../data/back-stack.ts";

  let { anchor, label, items, select, open = $bindable(false), position = "bottom-end",
    manual = false, closed, class: className, checked }: {
    anchor?: HTMLElement | null;
    label: string;
    items: MenuContent[];
    select: (id: string) => void;
    open?: boolean;
    position?: MenuPosition;
    manual?: boolean;
    closed?: (event?: Event) => void;
    class?: string;
    checked?: ReadonlySet<string>;
  } = $props();
  let menu = $state<MenuComponent>();

  $effect(() => {
    if (!anchor) return;
    const component = createMenu({
      opener: anchor, items: untrack(() => items), ariaLabel: label, position, class: className,
      layer: "top", manualOpen: manual,
      on: {
        open: () => { open = true; },
        close: ({ originalEvent }) => { open = false; closed?.(originalEvent); },
        select: ({ itemId }) => select(itemId),
      },
    });
    // 3.16.17 marks both the popup container and the inner list as the
    // named menu. Keep the list as the sole menu landmark.
    component.element.removeAttribute("role");
    component.element.removeAttribute("aria-label");
    menu = component;
    return () => {
      menu = undefined;
      component.destroy();
    };
  });

  $effect(() => {
    if (!menu) return;
    menu.setItems(items);
    menu.element.querySelector("[role=menu]")?.setAttribute("aria-label", label);
  });

  $effect(() => {
    if (!menu) return;
    if (open && !menu.isOpen()) menu.open(undefined, "keyboard");
    else if (!open && menu.isOpen()) menu.close();
  });

  $effect(() => {
    if (!menu || !open) return;
    const component = menu;
    // A sort menu has two independent radio groups, unlike Material's built-in
    // single menu selection. Declare their accessible state on the generated rows.
    let applyChecks: (() => void) | undefined;
    if (checked) {
      const current = checked;
      applyChecks = () => {
        for (const item of component.element.querySelectorAll<HTMLElement>("[data-id][role^=menuitem]")) {
          if (!item.dataset.id) continue;
          item.setAttribute("role", "menuitemradio");
          item.setAttribute("aria-checked", String(current.has(item.dataset.id)));
        }
      };
      applyChecks();
      component.on("positioned", applyChecks);
    }
    const unregister = registerBackHandler((source) => {
      if (source === "escape") return false;
      component.close(undefined, true);
      return true;
    });
    return () => {
      unregister();
      if (applyChecks) component.off("positioned", applyChecks);
    };
  });
</script>

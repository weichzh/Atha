<script lang="ts">
  import AnchoredMenu from "./ui/AnchoredMenu.svelte";
  import { fluentMarkup } from "../icons/catalog.ts";

  let {
    anchorEl, canEdit = true, onReply, onReference, onEdit, onRevisions, onDelete, onClose,
  }: {
    anchorEl: HTMLElement;
    canEdit?: boolean;
    onReply: () => void;
    onReference: () => void;
    onEdit: () => void;
    onRevisions: () => void;
    onDelete: () => void;
    onClose: () => void;
  } = $props();
  const items = $derived([
    { id: "reply", text: "回复这条消息", icon: fluentMarkup("arrow-reply") },
    { id: "reference", text: "引用此消息", icon: fluentMarkup("link") },
    ...(canEdit ? [{ id: "edit", text: "编辑正文", icon: fluentMarkup("edit") }] : []),
    { id: "revisions", text: "修订历史", icon: fluentMarkup("history") },
    { type: "divider" as const },
    { id: "delete", text: "删除此消息", icon: fluentMarkup("delete") },
  ]);
  function select(id: string) {
    ({ reply: onReply, reference: onReference, edit: onEdit, revisions: onRevisions, delete: onDelete })[
      id as "reply" | "reference" | "edit" | "revisions" | "delete"
    ]?.();
  }
</script>

<AnchoredMenu anchor={anchorEl} class="msg-menu" label="消息操作菜单" {items}
  manual open={true} {select} closed={onClose} />

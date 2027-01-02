<script lang="ts">
  import { fade } from "svelte/transition";
  import { Sheet } from "framework7-svelte";
  import { motion, prefersReducedMotion } from "../../shared/motion.ts";
  import type { ShelfSelection } from "./shelf-selection.svelte.ts";

  let { selection }: { selection: ShelfSelection } = $props();
  let name = $state("");
  const entry = $derived(selection.selected[0]);
  const groupId = $derived(selection.grouping.members.find(member => member.id === entry?.book.id)?.groupId);
  const group = $derived(selection.grouping.groups.find(item => item.id === groupId));
  const count = $derived(selection.ids.size);
  const saving = $derived(selection.saving);
</script>

<Sheet class="atha-sheet" opened={!!selection.panel} style="height:auto" backdrop swipeToClose closeByBackdropClick
  animate={!prefersReducedMotion()}
  onSheetClose={() => selection.show(null)} onSheetClosed={() => name = ""}>
  <div class="atha-sheet-body">
    <div class="atha-sheet-handle" aria-hidden="true"></div>
    <section aria-label="书籍操作面板">
      {#key selection.panel}
        <div class="panel-body" in:fade={motion.crossfade()}>
          {#if selection.panel === "details" && entry}
            <h2>{entry.book.title}</h2>
            <p>{entry.author || "未知作者"}</p>
            <p>{group?.name ?? "未分组"} · {entry.book.favorite ? "已收藏" : "未收藏"}</p>
            {#if entry.fact?.percent != null}<p>阅读进度 {entry.fact.percent}%</p>{/if}
          {:else if selection.panel === "groups"}
            <h2>将 {count} 本书移至分组</h2>
            <button disabled={saving} onclick={() => selection.show("create")}>新建分组</button>
            {#each selection.grouping.groups as item (item.id)}
              <button disabled={saving} onclick={() => selection.move({ groupId: item.id })}>
                {item.name}{count === 1 && groupId === item.id ? " ✓" : ""}
              </button>
            {/each}
            {#if selection.grouping.members.some(member => selection.ids.has(member.id))}
              <button disabled={saving} onclick={() => selection.move({ groupId: null })}>移出分组</button>
            {/if}
          {:else if selection.panel === "create"}
            <h2>新建分组</h2>
            <form onsubmit={event => { event.preventDefault(); if (name.trim()) selection.move({ name }); }}>
              <input aria-label="分组名称" placeholder="分组名称" bind:value={name} disabled={saving} />
              <button type="submit" disabled={saving || !name.trim()}>创建并移入 {count} 本书</button>
            </form>
          {:else if selection.panel === "remove"}
            <h2>将 {count} 本书移出书架？</h2>
            <p>保留书源、阅读进度和笔记。收藏、分类、自定义封面和分组归属将被清除，重新导入也无法恢复。</p>
            <button class="remove" disabled={saving} onclick={() => selection.remove()}>确认移出</button>
          {/if}
        </div>
      {/key}
      {#if selection.error}<p role="alert">{selection.error}</p>{/if}
      <button class="dismiss" disabled={saving} onclick={() => selection.back()}>
        {selection.panel === "details" ? "关闭" : "取消"}
      </button>
    </section>
  </div>
</Sheet>

<style>
  section { max-height: 70dvh; overflow-y: auto; padding: 4px 4px 0; overflow-wrap: anywhere; }
  h2 { font-size: 19px; margin: 0 0 12px; }
  p { line-height: 1.6; }
  button, input {
    display: block; position: relative; overflow: hidden; width: 100%; min-height: 48px;
    border: none; border-radius: 10px; background: transparent; color: var(--accent); font: inherit; font-size: 16px;
  }
  button {
    transition: background var(--motion-fast) var(--motion-ease-std), transform var(--motion-fast) var(--motion-ease-out);
  }
  button:active:enabled {
    background: var(--rule);
    transform: scale(var(--motion-press-card));
  }
  input { border-radius: 0; border-bottom: 1px solid var(--accent); color: inherit; }
  button:disabled { opacity: .45; }
  .dismiss { border-radius: 0; border-top: 1px solid var(--rule); color: inherit; }
  .remove, [role="alert"] { color: #ac3526; }
  @media (prefers-reduced-motion: reduce) {
    button { transition: background var(--motion-fast) var(--motion-ease-std); }
    button:active:enabled { transform: none; }
  }
</style>

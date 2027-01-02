<script lang="ts">
  import { fade } from "svelte/transition";
  import { Button, Page, SkeletonBlock, f7 } from "framework7-svelte";
  import { motion } from "../../shared/motion.ts";
  import type { ShelfState } from "./shelf-state.svelte.ts";
  import ShelfHeader from "./ShelfHeader.svelte";
  import BookGrid from "./BookGrid.svelte";
  import SortSheet from "./SortSheet.svelte";

  let { shelf, liftedBookId = null }: { shelf: ShelfState; liftedBookId?: string | null } = $props();
  let area: HTMLElement | null;
  function restoreScroll(node: HTMLElement) {
    const content = node.closest<HTMLElement>(".page-content")!;
    area = content;
    content.scrollTop = shelf.scroll;
    const save = () => shelf.scroll = content.scrollTop;
    content.addEventListener("scroll", save);
    return { destroy() { content.removeEventListener("scroll", save); area = null; } };
  }

  $effect(() => {
    if (!shelf.notice) return;
    const toast = f7.toast.create({ text: shelf.notice, closeTimeout: 4000, position: "center" });
    toast.open();
    return () => toast.destroy();
  });
</script>

<Page withSubnavbar={!!shelf.count}>
  {#snippet fixedContent()}
    <ShelfHeader {shelf} add={async () => { await shelf.add(); area?.scrollTo(0, 0); }} />
  {/snippet}
  {#if shelf.loading}
    <div class="loading skeleton-effect-wave" role="status" aria-label="正在加载书架">
      {#each Array(6) as _}<div><SkeletonBlock height="100%" width="100%" effect="wave" borderRadius="0" /></div>{/each}
    </div>
  {:else if shelf.failed}
    <div class="empty" in:fade={motion.crossfade()}><p role="alert">无法加载书架</p><Button type="button" onclick={() => shelf.load()}>重新加载</Button></div>
  {:else if !shelf.count}
    <div class="empty" in:fade={motion.crossfade()}>
      <h2>书架还是空的</h2>
      <p>从本机选择一本书，开始阅读。</p>
      {#if shelf.canImport}<div><Button type="button" fill round onclick={() => shelf.add()}>导入本地书籍</Button></div>{/if}
    </div>
  {:else}
    {#key shelf.group?.id}
      <main use:restoreScroll class:withBar={!!shelf.current || shelf.selection.active} in:fade={motion.crossfade()}>
        {#if shelf.items.length}
          <BookGrid {shelf} {liftedBookId} />
        {:else if shelf.group && !shelf.query.trim()}
          <div class="empty" in:fade={motion.crossfade()}><p role="status">这个分组还没有书</p>
            <Button type="button" onclick={() => shelf.leaveGroup()}>返回全部藏书</Button>
          </div>
        {:else}
          <div class="empty" in:fade={motion.crossfade()}><p role="status">没有找到相关书籍</p><Button type="button" onclick={() => shelf.query = ""}>清除搜索</Button></div>
        {/if}
      </main>
    {/key}
  {/if}
</Page>
{#if shelf.count}
  <SortSheet opened={shelf.sorting} order={shelf.order} close={() => shelf.sorting = false}
    choose={order => { shelf.chooseOrder(order); shelf.scroll = 0; area?.scrollTo(0, 0); }} />
{/if}

<style>
  main, .loading { padding: var(--shelf-header-spacing) 18px calc(24px + var(--bottom)); }
  main.withBar { padding-bottom: calc(108px + var(--bottom)); }
  .loading { display: grid; grid-template-columns: repeat(3, 1fr); gap: 56px 15px; }
  .loading div { aspect-ratio: 2/3; }
  .empty { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 50dvh; padding-inline: 18px; }
  .empty h2 { margin: 0; }
</style>

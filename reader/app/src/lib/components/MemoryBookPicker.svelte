<script lang="ts">
  import SelectField from "./ui/SelectField.svelte";
  import Overlay from "./ui/Overlay.svelte";
  import MaterialTextField from "./ui/TextField.svelte";
  import MaterialButton from "./ui/Button.svelte";
  import FluentIcon from "./ui/FluentIcon.svelte";

  import type { LibraryBook } from "../../library.ts";
  import { bookSorts, browseShelf, indexShelf, recentReadingSort } from "../../shelf-browse.ts";
  import { readShelfReading } from "../../shelf-reading.ts";
  import { listLibraryBooks } from "../data/library-adapter.ts";
  import BookCover from "./BookCover.svelte";

  interface Props {
    open: boolean;
    books: LibraryBook[];
    currentBook: LibraryBook | null;
    onConfirm: (book: LibraryBook | null) => void;
  }

  let { open = $bindable(false), books, currentBook, onConfirm }: Props = $props();
  const radioName = $props.id();
  const orders = [recentReadingSort, ...bookSorts] as const;
  type PickerOrder = { field: (typeof orders)[number][0]; reversed: boolean };
  const initialOrder = { field: "lastRead", reversed: false } as const;
  let query = $state("");
  let order = $state<PickerOrder>(initialOrder);
  let draft = $state.raw<LibraryBook | null | undefined>(null);
  let refreshedBooks = $state.raw<LibraryBook[] | null>(null);
  let checking = $state(false);
  let error = $state("");
  let revision = 0;

  const shelf = $derived(refreshedBooks ?? books);
  const entries = $derived(open ? indexShelf(shelf, readShelfReading(shelf)) : []);
  const matches = $derived(browseShelf(entries, query, order, true));
  const currentOrder = $derived(orders.find(([field]) => field === order.field)!);
  const directionLabel = $derived(currentOrder[order.reversed ? 3 : 2]);
  const choice = $derived(draft && !shelf.some((book) => sameRegistration(book, draft)) ? undefined : draft);

  function sameRegistration(book: LibraryBook, selected: LibraryBook | null | undefined): boolean {
    return book.id === selected?.id && book.registration === selected.registration;
  }

  function onOpenChange(next: boolean) {
    revision += 1;
    if (!next) return;
    query = "";
    order = initialOrder;
    draft = currentBook;
    refreshedBooks = null;
    checking = false;
    error = "";
  }

  function choose(book: LibraryBook | null) {
    draft = book;
    error = "";
  }

  async function confirm() {
    if (checking || choice === undefined) return;
    if (!choice) {
      open = false;
      onConfirm(null);
      return;
    }
    const selected = choice;
    const request = ++revision;
    checking = true;
    error = "";
    try {
      const latest = await listLibraryBooks();
      if (!open || request !== revision) return;
      refreshedBooks = latest;
      const book = latest.find((entry) => sameRegistration(entry, selected));
      if (!book) {
        // Even the same content may have been removed and registered anew.
        // Require an explicit new choice; never substitute by title.
        draft = undefined;
        error = "这本书已从书架变更，请重新选择。";
        return;
      }
      open = false;
      onConfirm(book);
    } catch {
      if (open && request === revision) error = "暂时无法核对书架，请重试。";
    } finally {
      if (request === revision) checking = false;
    }
  }
</script>

<MaterialButton class="memory-picker-trigger" variant={currentBook ? "tonal" : "outlined"}
  aria-haspopup="dialog" aria-expanded={open}
  aria-label={currentBook ? `挑书：${currentBook.title}` : "挑书"}
  title={currentBook ? `挑书：${currentBook.title}` : "挑书"}
  onclick={() => { onOpenChange(true); open = true; }}>
  <FluentIcon name="library" size={18} /><span class="picker-caption">挑书</span>
</MaterialButton>
<Overlay bind:open label="挑书" headline="挑书" mobileSheet focusPanel class="memory-book-picker" closed={() => onOpenChange(false)}>
  <div class="picker-body">
      <div class="picker-tools">
        <label class="picker-search">
          <FluentIcon name="search" size={16} />
          <MaterialTextField type="search" aria-label="查找书名或作者" placeholder="查找书名或作者" bind:value={query} />
        </label>
        <div class="picker-order">
          <SelectField label="挑书排序" value={order.field}
            options={orders.map(([value, label]) => ({ value, label }))}
            select={(field) => (order = { field, reversed: false })} />
          <MaterialButton variant="tonal" class="direction" type="button" aria-label={`反转挑书排序：当前${directionLabel}`} onclick={() => (order = { ...order, reversed: !order.reversed })}>
            {#if order.reversed}<FluentIcon name="arrow-up" size={15} />{:else}<FluentIcon name="arrow-down" size={15} />{/if}
            {directionLabel}
          </MaterialButton>
        </div>
      </div>
      <div class="picker-list" role="radiogroup" aria-label="记忆书籍范围">
        <label class="picker-row app-field-focus" class:chosen={choice === null}>
          <input type="radio" name={radioName} value="" checked={choice === null} disabled={checking} onchange={() => choose(null)} />
          <span class="picker-cover all-books"><FluentIcon name="book-open" size={17} /></span>
          <span class="picker-book"><strong>全部书籍</strong></span>
          {#if choice === null}<FluentIcon name="checkmark" size={18} />{/if}
        </label>
        {#each matches as entry, index (entry.book.id)}
          {@const { book, author, fact } = entry}
          {@const checked = choice?.id === book.id}
          <label class="picker-row app-field-focus" class:chosen={checked}>
            <input type="radio" name={radioName} value={book.id} {checked}
              disabled={checking} onchange={() => choose(book)} />
            <span class="picker-cover"><BookCover {book} {index} compact showFavorite={false} /></span>
            <span class="picker-book">
              <strong>{book.title}</strong>
              {#if author}<span>{author}</span>{/if}
            </span>
            {#if order.field === "lastRead" && fact?.lastReadDate}
              <span class="picker-fact tabular">{fact.lastReadDate}</span>
            {:else if order.field === "progress" && fact?.percent != null}
              <span class="picker-fact tabular">{fact.percent}%</span>
            {/if}
            {#if checked}<FluentIcon name="checkmark" size={18} />{/if}
          </label>
        {:else}
          <p class="picker-empty" role="status">{query.trim() ? "没有找到符合条件的书。" : "书架上还没有书。"}</p>
        {/each}
      </div>
      {#if error || choice === undefined}
        <p class="picker-error" role="alert">{error || "所选书籍已变更，请重新选择。"}</p>
      {/if}
      <div class="picker-actions">
        <MaterialButton variant="text" onclick={() => (open = false)}>取消</MaterialButton>
        <MaterialButton variant="filled" type="button" aria-disabled={checking || choice === undefined} onclick={confirm}>
          {checking ? "正在核对…" : "确认"}
        </MaterialButton>
      </div>
  </div>
</Overlay>

<style>
  @media (max-width: 420px) {
    .picker-caption { display: none; }
    :global(.memory-picker-trigger.mtrl-button) { min-inline-size: 44px; padding-inline: 8px; }
  }

  :global(.memory-picker-trigger) {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 44px;
    min-height: 44px;
    padding-inline: 10px;
    background: var(--bg-well);
    color: var(--ink-secondary);
  }
  :global(.memory-picker-trigger.scoped) {
    color: var(--accent);
    background: var(--accent-soft);
  }
  :global(.memory-picker-trigger.scoped:hover) {
    background: var(--accent-soft-hover);
  }

  :global(.memory-book-picker .picker-title) {
    margin: 0;
    font-size: 20px;
    line-height: 1.25;
    font-weight: 650;
  }
  .picker-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-block-size: min(520px, calc(100dvh - 148px - var(--app-safe-area-top) - var(--app-safe-area-bottom)));
  }
  .picker-tools { display: grid; gap: 6px; flex: none; }
  .picker-search {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding-inline: 12px;
    color: var(--ink-secondary);
  }


  .picker-order { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }




  .picker-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .picker-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 5px 10px;
    border-radius: var(--radius-xs);
    cursor: pointer;
  }
  .picker-row:hover { background: var(--bg-well); }
  .picker-row.chosen { background: var(--accent-soft); color: var(--accent); }
  .picker-row input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .picker-row > :global(svg) { flex: none; }
  .picker-cover { width: 26px; flex: none; }
  .all-books { display: grid; min-height: 36px; place-items: center; }
  .picker-book { flex: 1; min-width: 0; }
  .picker-book > * {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .picker-book strong { font-size: 14px; font-weight: 600; }
  .picker-book span, .picker-fact { font-size: 12px; color: var(--ink-secondary); }
  .picker-fact { flex: none; white-space: nowrap; }
  .picker-empty, .picker-error { margin: 0; color: var(--ink-secondary); font-size: 14px; }
  .picker-empty { padding: 10px; }
  .picker-actions { flex: none; display: flex; justify-content: flex-end; gap: 8px; }
  .picker-actions > :global(button) { min-width: 64px; min-height: 44px; }

</style>

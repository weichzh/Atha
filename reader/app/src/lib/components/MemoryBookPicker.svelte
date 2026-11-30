<script lang="ts">
  import { ArrowDown, ArrowUp, BookOpen, Check, ChevronDown, LibraryBig, Search } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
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
  let panel = $state<HTMLDivElement | null>(null);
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

<Dialog.Root bind:open {onOpenChange}>
  <Dialog.Trigger type="button" class={`memory-picker-trigger pill-btn${currentBook ? " scoped" : ""}`}
    aria-label={currentBook ? `挑书：${currentBook.title}` : "挑书"} title={currentBook ? `挑书：${currentBook.title}` : "挑书"}>
    <LibraryBig size={18} aria-hidden="true" />
    <span class="trigger-caption">挑书</span>
  </Dialog.Trigger>
  <Dialog.Portal>
    <Dialog.Overlay class="atha-dialog-overlay" />
    <Dialog.Content class="atha-dialog-content memory-book-picker" bind:ref={panel} tabindex={-1}
      onOpenAutoFocus={(event) => {
      // Start with the drawer visible, rather than summoning a touch keyboard.
      event.preventDefault();
      panel?.focus({ preventScroll: true });
    }}>
      <Dialog.Title class="picker-title">挑书</Dialog.Title>
      <div class="picker-tools">
        <label class="picker-search well-input">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="查找书名或作者" placeholder="查找书名或作者" bind:value={query} />
        </label>
        <div class="picker-order">
          <label class="picker-sort">
            <select aria-label="挑书排序" value={order.field} onchange={(event) => {
              order = { field: event.currentTarget.value as PickerOrder["field"], reversed: false };
            }}>
              {#each orders as [field, label] (field)}
                <option value={field}>{label}</option>
              {/each}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
          <button type="button" class="pill-btn direction" aria-label={`反转挑书排序：当前${directionLabel}`}
            onclick={() => (order = { ...order, reversed: !order.reversed })}>
            {#if order.reversed}<ArrowUp size={15} aria-hidden="true" />{:else}<ArrowDown size={15} aria-hidden="true" />{/if}
            {directionLabel}
          </button>
        </div>
      </div>
      <div class="picker-list" role="radiogroup" aria-label="记忆书籍范围">
        <label class="picker-row app-field-focus" class:chosen={choice === null}>
          <input type="radio" name={radioName} value="" checked={choice === null} disabled={checking} onchange={() => choose(null)} />
          <span class="picker-cover all-books"><BookOpen size={17} aria-hidden="true" /></span>
          <span class="picker-book"><strong>全部书籍</strong></span>
          {#if choice === null}<Check size={18} aria-hidden="true" />{/if}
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
            {#if checked}<Check size={18} aria-hidden="true" />{/if}
          </label>
        {:else}
          <p class="picker-empty" role="status">{query.trim() ? "没有找到符合条件的书。" : "书架上还没有书。"}</p>
        {/each}
      </div>
      {#if error || choice === undefined}
        <p class="picker-error" role="alert">{error || "所选书籍已变更，请重新选择。"}</p>
      {/if}
      <div class="picker-actions">
        <Dialog.Close type="button" class="pill-btn">取消</Dialog.Close>
        <button type="button" class="accent-btn" aria-disabled={checking || choice === undefined} onclick={confirm}>
          {checking ? "正在核对…" : "确认"}
        </button>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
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
  .trigger-caption { font-size: 14px; }

  :global(.atha-dialog-content.memory-book-picker) {
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow: hidden;
    max-height: min(720px, calc(100dvh - 48px));
    padding: 20px;
    background: var(--bg-surface);
  }
  :global(.memory-book-picker .picker-title) {
    margin: 0;
    font-size: 20px;
    line-height: 1.25;
    font-weight: 650;
  }
  .picker-tools { display: grid; gap: 6px; }
  .picker-search {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding-inline: 12px;
    color: var(--ink-secondary);
  }
  .picker-search input {
    width: 100%;
    min-width: 0;
    height: 44px;
    font-size: 16px;
    color: var(--ink-primary);
  }
  .picker-search input::placeholder { color: var(--ink-secondary); }
  .picker-order { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .picker-sort {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .picker-sort select {
    appearance: none;
    min-height: 44px;
    padding: 0 30px 0 12px;
    border-radius: var(--radius-pill);
    background: var(--bg-well);
    color: var(--ink-primary);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
  .picker-sort :global(svg) { position: absolute; right: 9px; pointer-events: none; }
  .direction {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    white-space: nowrap;
    font-size: 14px;
    color: var(--ink-secondary);
  }
  .picker-list {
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
  .picker-actions { display: flex; justify-content: flex-end; gap: 8px; }
  .picker-actions > :global(button) { min-width: 64px; min-height: 44px; }

  @media (max-width: 520px) {
    .trigger-caption { display: none; }
    :global(.atha-dialog-content.memory-book-picker) {
      left: 0;
      top: 0;
      transform: none;
      width: 100%;
      max-height: min(75dvh, calc(100dvh - var(--app-safe-area-bottom)));
      border-radius: 0 0 var(--radius-xl) var(--radius-xl);
      padding: calc(14px + var(--app-safe-area-top)) max(14px, var(--app-safe-area-right)) 14px max(14px, var(--app-safe-area-left));
    }
    @media (prefers-reduced-motion: no-preference) {
      :global(.atha-dialog-content.memory-book-picker) { animation: book-picker-drop 180ms var(--ease-smooth) both; }
    }
  }
  @keyframes book-picker-drop {
    from { translate: 0 -12px; opacity: 0; }
  }
</style>

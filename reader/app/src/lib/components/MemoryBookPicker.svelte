<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import { fluentMarkup } from "../icons/catalog.ts";
  import RadioChoice from "./ui/RadioChoice.svelte";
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
  const compactTrigger = new MediaQuery("(max-width: 420px)");
</script>

{#key compactTrigger.current}
  <MaterialButton class="memory-picker-trigger" kind={compactTrigger.current ? "icon" : "button"}
    icon={compactTrigger.current ? undefined : fluentMarkup("library")}
    variant={currentBook ? "tonal" : "outlined"} aria-haspopup="dialog" aria-expanded={open}
    aria-label={currentBook ? `挑书：${currentBook.title}` : "挑书"}
    title={currentBook ? `挑书：${currentBook.title}` : "挑书"}
    onclick={() => { onOpenChange(true); open = true; }}>
    {#if compactTrigger.current}<FluentIcon name="library" size={24} />{:else}挑书{/if}
  </MaterialButton>
{/key}
<Overlay bind:open label="挑书" headline="挑书" mobileSheet focusPanel class="memory-book-picker" closed={() => onOpenChange(false)}>
  <div class="picker-body">
      <div class="picker-tools">
        <MaterialTextField type="search" leadingIcon={fluentMarkup("search")}
          aria-label="查找书名或作者" placeholder="查找书名或作者" bind:value={query} />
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
        <RadioChoice class="picker-row" name={radioName} value="" label="全部书籍" checked={choice === null} disabled={checking} choose={() => choose(null)}>
          <span class="picker-content">
            <span class="picker-cover all-books"><FluentIcon name="book-open" size={17} /></span>
            <span class="picker-book"><strong>全部书籍</strong></span>
          </span>
        </RadioChoice>
        {#each matches as entry, index (entry.book.id)}
          {@const { book, author, fact } = entry}
          {@const checked = choice?.id === book.id}
          <RadioChoice class="picker-row" name={radioName} value={book.id}
            label={author ? `${book.title} ${author}` : book.title} {checked}
            disabled={checking} choose={() => choose(book)}>
            <span class="picker-content">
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
            </span>
          </RadioChoice>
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
  :global(.memory-picker-trigger) { flex: none; }

  .picker-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-block-size: min(520px, calc(100dvh - 148px - var(--app-safe-area-top) - var(--app-safe-area-bottom)));
  }
  .picker-tools { display: grid; gap: 6px; flex: none; }



  .picker-order { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }




  .picker-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .picker-list :global(.picker-row .mtrl-radios__text) { min-inline-size: 0; flex: 1; }
  .picker-content { display: flex; align-items: center; gap: 8px; min-inline-size: 0; }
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

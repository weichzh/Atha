<script lang="ts">
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import {
    ArrowDown,
    ArrowUp,
    ArrowDownUp,
    Check,
    ChevronLeft,
    ChevronRight,
    Folder,
    FolderInput,
    Pencil,
    Heart,
    Image,
    LayoutGrid,
    List,
    Plus,
    RotateCcw,
    Search,
    SquareCheckBig,
    Tag,
    Trash2,
    X,
  } from "@lucide/svelte";
  import { Dialog, DropdownMenu, Switch, Tabs } from "bits-ui";
  import { onMount, tick } from "svelte";
  import { fade, scale } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import {
    importBookPaths,
    importFailureMessage,
    libraryAvailable,
    openBook,
    openFailureMessage,
    resumeBookDataDeletions,
    shelfRegistration,
    takeStartupImport,
    type LibraryBook,
    type LibraryShelf,
    type ShelfGroup,
    type ShelfGroupChange,
    type ShelfGrouping,
    type ShelfRegistration,
  } from "../../library.ts";
  import { registerBackHandler } from "../data/back-stack.ts";
  import type { DesktopMenuItem } from "../data/desktop-edit-menu.ts";
  import { isTauriRuntime } from "../data/runtime.ts";
  import {
    browseShelf,
    chooseShelfSort,
    indexShelf,
    parseOrganizationField,
    recentShelf,
    shelfRangeEntries,
    shelfRanges,
    shelfSorts,
    type ShelfEntry,
    type ShelfLayout,
    type ShelfOrder,
    type ShelfRange,
  } from "../../shelf-browse.ts";
  import { readShelfReading } from "../../shelf-reading.ts";
  import {
    emptyShelfPosition,
    readShelfSession,
    writeShelfSession,
    type ShelfOrigin,
  } from "../../shelf-session.ts";
  import {
    applyShelfRemoval,
    changeLibraryShelfGroups,
    importLibraryBooks,
    listLibraryShelf,
    resetLibraryBookCover,
    resumeLibraryLocalDataRestore,
    setLibraryBookCover,
    updateLibraryBookOrganization,
  } from "../data/library-adapter.ts";
  import { uiPrefs } from "../data/ui-prefs.svelte.ts";
  import RecentReadingDrawer from "./RecentReadingDrawer.svelte";
  import BookCover from "./BookCover.svelte";
  import ShelfFolderPreview from "./ShelfFolderPreview.svelte";
  import ConfirmDialog from "./ConfirmDialog.svelte";

  interface Props {
    active: boolean;
    pendingCoverSource?: HTMLElement;
    onOpenReader: (book: LibraryBook, origin: ShelfOrigin, trigger?: HTMLElement) => Promise<void>;
    onBookMenu?: (event: MouseEvent | KeyboardEvent, actions: DesktopMenuItem[]) => void;
    onBooksUpdated?: (books: LibraryBook[]) => void;
    onSelectingChange: (selecting: boolean) => void;
  }

  let { active, pendingCoverSource, onOpenReader, onBookMenu, onBooksUpdated, onSelectingChange }: Props = $props();

  let books = $state<LibraryBook[]>([]);
  let grouping = $state<ShelfGrouping>({ groups: [], members: [] });
  let scope = $state<string | undefined>(); // A folder ID; root ranges are independent.
  let range = $state<ShelfRange>("all");
  let rangeTabs = $state<Record<ShelfRange, HTMLButtonElement | null>>({ all: null, favorites: null });
  let rootQuery = $state("");
  let rootScroll = 0;
  let rootOffset: number | undefined;
  let scopeHeading = $state<HTMLHeadingElement>();
  let manageGroupButton = $state<HTMLButtonElement>();
  let groupDialog = $state<"create" | "manage" | "move">("create");
  let groupDialogOpen = $state(false);
  let groupDeleteOpen = $state(false);
  let groupDialogTrigger: HTMLElement | undefined;
  let groupCancelButton = $state<HTMLButtonElement>();
  let groupBatch = $state.raw<ShelfRegistration[]>([]);
  let groupBatchInvalid = $state(false);
  let groupName = $state("");
  let groupError = $state("");
  let groupRevision = 0;
  const activeGroup = $derived(grouping.groups.find((group) => group.id === scope));
  const members = $derived.by(() => {
    const registrations = new Map(books.map((book) => [book.id, shelfRegistration(book).registration]));
    return new Map(grouping.members
      .filter(({ id, registration }) => registrations.get(id) === registration)
      .map(({ id, groupId }) => [id, groupId]));
  });
  let loading = $state(true);
  let loadFailed = $state(false);
  let dragActive = $state(false);
  let sessionReady = $state(false);
  let shelfLoadGeneration = 0;
  let searchQuery = $state("");
  let sort = $state<ShelfOrder>({ field: "title", reversed: false });
  let layout = $state<ShelfLayout>("grid");
  const componentId = $props.id();
  const sortDirectionId = `${componentId}-sort`;
  let sortMenuOpen = $state(false);
  const sortDirection = $derived.by(() => {
    const [, label, forward, reverse] = shelfSorts.find(([field]) => field === sort.field)!;
    return `${label}：${sort.reversed ? reverse : forward}`;
  });
  const searchFieldId = `${componentId}-search`;
  let searchInput = $state<HTMLInputElement>();
  let searchToggle = $state<HTMLButtonElement>();
  let selectionSearchOpen = $state(false);
  let coverRevision = $state<Record<string, number>>({});
  let statusMessage = $state<string | null>(null);

  // Scroll containers for C4 continuity
  let pageEl = $state<HTMLElement | null>(null);
  let sortStripEl = $state<HTMLElement>();
  let recentScroll = $state(0);
  let recentDrawerOpen = $state(false);
  let recentDrawer = $state<RecentReadingDrawer>();

  let selecting = $state(false);
  const searchOpen = $derived(!selecting || selectionSearchOpen);
  let selection = $state<ReadonlyMap<string, string>>(new Map());
  let batchBusy = $state(false);
  const canMoveGroupBatch = $derived(!batchBusy && !groupBatchInvalid && groupBatch.length > 0);
  let selectionToggle = $state<HTMLButtonElement>();
  let selectionOrigin: HTMLElement | undefined;
  let press: { id: number; x: number; y: number; target: HTMLElement } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let ignoreClick: HTMLElement | undefined;

  // Edit Organization Dialog
  let editBook = $state<LibraryBook | null>(null);
  let editFavorite = $state(false);
  let editTagsText = $state("");
  let editSubjectsText = $state("");
  let editSeriesText = $state("");
  let editDialogOpen = $state(false);

  // Confirm Dialog for remove / delete
  let confirmState = $state<{
    open: boolean;
    mode: "remove" | "delete";
    targets: LibraryBook[];
  }>({ open: false, mode: "remove", targets: [] });
  const confirmTarget = $derived(confirmState.targets.length === 1
    ? `《${confirmState.targets[0].title}》`
    : `选中的 ${confirmState.targets.length} 册书`);

  const readingMap = $derived(readShelfReading(books));
  const entries = $derived(indexShelf(books, readingMap));
  const recentEntries = $derived(recentShelf(entries));
  const scopedEntries = $derived(scope
    ? entries.filter(({ book }) => members.get(book.id) === scope)
    : shelfRangeEntries(entries, range));
  const sortedEntries = $derived(browseShelf(scopedEntries, searchQuery, sort));
  const showFolders = $derived(!scope && range === "all" && !searchQuery.trim());
  type FolderSlot = { kind: "group"; id: string; group: ShelfGroup; count: number; covers: ShelfEntry[] };
  type ShelfSlot = FolderSlot | { kind: "book"; id: string; entry: ShelfEntry };
  const slots = $derived.by(() => {
    const slots: ShelfSlot[] = [];
    const folders = new Map<string, FolderSlot>(showFolders ? grouping.groups.map((group) =>
      [group.id, { kind: "group", id: `group:${group.id}`, group, count: 0, covers: [] }]) : []);
    for (const entry of sortedEntries) {
      const folder = folders.get(members.get(entry.book.id) ?? "");
      if (folder) {
        // The first sorted member determines the folder's location in this sort direction.
        if (folder.count++ === 0) slots.push(folder);
        if (folder.covers.length < 4) folder.covers.push(entry);
      } else {
        slots.push({ kind: "book", id: entry.book.id, entry });
      }
    }
    // Empty groups have no sort key. Keep their creation order at the end.
    for (const folder of folders.values()) if (!folder.count) slots.push(folder);
    return slots;
  });
  const filteredEntries = $derived(slots.flatMap((slot) => slot.kind === "book" ? [slot.entry] : []));
  const selectedBooks = $derived(
    filteredEntries.filter(({ book }) => isSelected(book)).map(({ book }) => book),
  );
  const allFilteredSelected = $derived(filteredEntries.length > 0 && selectedBooks.length === filteredEntries.length);
  const singleBook = $derived(selectedBooks.length === 1 ? selectedBooks[0] : undefined);
  const favoriteLabel = $derived(selectedBooks.every((book) => book.favorite) ? "取消收藏" : "收藏");

  let statusTimer: ReturnType<typeof setTimeout> | null = null;
  function notify(msg: string) {
    statusMessage = msg;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      statusMessage = null;
    }, 2600);
  }

  function persistSession(origin?: ShelfOrigin) {
    const pos = emptyShelfPosition();
    pos.y = window.scrollY;
    pos.recentX = recentScroll;
    pos.sortX = sortStripEl?.scrollLeft ?? 0;
    if (origin) {
      pos.anchor = origin;
      pos.focus = origin;
    }
    writeShelfSession({
      query: searchQuery,
      range,
      ...(scope && { scope, rootQuery, rootScroll, rootOffset }),
      sort,
      layout,
      position: pos,
    });
  }

  export function rememberOpenOrigin(origin: ShelfOrigin) {
    persistSession(origin);
  }

  async function restoreSessionAndFocus() {
    const saved = readShelfSession();
    scope = grouping.groups.some((group) => group.id === saved.scope)
      ? saved.scope : undefined;
    range = saved.range;
    rootQuery = saved.rootQuery ?? "";
    rootScroll = saved.rootScroll ?? 0;
    rootOffset = saved.rootOffset;
    searchQuery = saved.scope && !scope ? rootQuery : saved.query;
    sort = saved.sort;
    layout = saved.layout;
    await tick();
    await tick();
    if (saved.position.focus) {
      const target = findOpenTrigger(saved.position.focus);
      if (target) {
        if (saved.position.focus.area === "catalog" && saved.position.focus.offset > 0) {
          window.scrollBy(0, target.getBoundingClientRect().top - saved.position.focus.offset);
          await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
          const drift = target.getBoundingClientRect().top - saved.position.focus.offset;
          if (Math.abs(drift) > 1) window.scrollBy(0, drift);
        }
        target.focus({ preventScroll: true });
      } else {
        focusRangeEntry();
      }
    } else if (saved.position.y > 0) {
      window.scrollTo({ top: saved.position.y, behavior: "instant" as ScrollBehavior });
    }
    recentScroll = saved.position.recentX;
    if (sortStripEl) sortStripEl.scrollLeft = saved.position.sortX;
    sessionReady = true;
  }

  async function loadShelf(isReturn = false) {
    const generation = ++shelfLoadGeneration;
    loading = true;
    sessionReady = false;
    loadFailed = false;
    try {
      if (isTauriRuntime() && libraryAvailable) {
        await resumeLibraryLocalDataRestore();
        if (generation !== shelfLoadGeneration) return;
        await resumeBookDataDeletions();
        if (generation !== shelfLoadGeneration) return;
      }

      const loaded = await listLibraryShelf();
      if (generation !== shelfLoadGeneration) return;
      applyShelf(loaded);
      loading = false;
      await restoreSessionAndFocus();
      if (generation !== shelfLoadGeneration) return;

      if (!isReturn && isTauriRuntime() && libraryAvailable) {
        const startup = await takeStartupImport();
        if (generation !== shelfLoadGeneration) return;
        if (startup?.bookId) {
          if (scope) {
            scope = undefined;
            searchQuery = rootQuery;
            await tick();
          }
          const target = books.find((b) => b.id === startup.bookId);
          if (target) {
            const cardEl = document.querySelector<HTMLElement>(
              `.shelf-catalog [data-shelf-open="${target.id}"]`,
            );
            persistSession({
              id: target.id,
              area: "catalog",
              offset: cardEl ? cardEl.getBoundingClientRect().top : 0,
            });
          }
          await openBook(startup.bookId);
          return;
        }
        if (startup?.failed) {
          notify("未能识别或导入所选文件");
        }
      }
    } catch {
      if (generation !== shelfLoadGeneration) return;
      books = [];
      onBooksUpdated?.(books);
      loadFailed = true;
      loading = false;
      notify("无法加载本地书库");
    }
  }

  onMount(() => {
    let disposed = false;
    let unlistenDrop: (() => void) | null = null;
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void loadShelf(true);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    const unregisterBack = registerBackHandler((source) => {
      if (!active) return false;
      if (sortMenuOpen) {
        if (source === "escape") return false;
        sortMenuOpen = false;
        return true;
      }
      if (recentDrawerOpen) {
        if (source === "escape") return false; // The modal receives the native cancel event.
        recentDrawer?.dismiss();
        return true;
      }
      if (batchBusy) return true;
      if (groupDeleteOpen || groupDialogOpen) {
        if (source === "escape") return false;
        if (groupDeleteOpen) {
          groupDeleteOpen = false;
          void tick().then(() => manageGroupButton?.focus());
        } else {
          closeGroupDialog();
        }
        return true;
      }
      if (confirmState.open || editDialogOpen) {
        if (source === "escape") return false; // Let Bits UI dismiss its own top layer.
        if (confirmState.open) confirmState.open = false;
        else editDialogOpen = false;
        return true;
      }
      if (!selecting) {
        if (source === "back" && (searchQuery || document.activeElement === searchInput)) {
          searchQuery = "";
          searchInput?.blur();
          return true;
        }
        if (scope) {
          void leaveScope();
          return true;
        }
        return false;
      }
      if (selectionSearchOpen && (source === "back" || document.activeElement?.closest(".search-pill"))) {
        closeSelectionSearch();
      } else {
        exitSelection(true);
      }
      return true;
    });

    if (isTauriRuntime() && libraryAvailable) {
      void getCurrentWebview()
        .onDragDropEvent(async (event) => {
          if (disposed) return;
          const payload = event.payload;
          if (payload.type === "enter" || payload.type === "over") {
            dragActive = true;
          } else if (payload.type === "leave") {
            dragActive = false;
          } else if (payload.type === "drop") {
            dragActive = false;
            if (loading || batchBusy || groupDialogOpen || groupDeleteOpen || !payload.paths.length) return;
            try {
              const report = await importBookPaths(payload.paths);
              groupRevision++;
              books = report.books;
              onBooksUpdated?.(books);
              if (report.failures.length) {
                notify(importFailureMessage(report.failures[0].code));
              } else {
                notify("已导入拖放的书籍");
              }
            } catch (err) {
              notify(openFailureMessage(err));
            }
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlistenDrop = fn;
        })
        .catch(() => {});
    }

    void loadShelf(false);

    return () => {
      disposed = true;
      window.removeEventListener("pageshow", onPageShow);
      unlistenDrop?.();
      unregisterBack();
      cancelHold();
      onSelectingChange(false);
    };
  });

  $effect(() => {
    if (!loading && sessionReady) {
      persistSession();
    }
  });

  function findOpenTrigger(origin: ShelfOrigin, trigger?: HTMLElement): HTMLElement | null {
    if (trigger?.isConnected && trigger.getClientRects().length && !trigger.closest("[inert]")) return trigger;
    const id = CSS.escape(origin.id);
    const find = (selector: string) => [...(pageEl?.querySelectorAll<HTMLElement>(selector) ?? [])]
      .find((el) => el.getClientRects().length && !el.closest("[inert]"));
    return find(`[data-shelf-area="${origin.area}"][data-book-id="${id}"]`)
      ?? (origin.area === "recent" ? find("[data-shelf-recent-return]") : undefined)
      ?? find(`[data-shelf-open="${id}"]`) ?? null;
  }

  export function restoreOpenFocus(origin: ShelfOrigin, trigger?: HTMLElement) {
    const target = findOpenTrigger(origin, trigger);
    if (target) target.focus({ preventScroll: true });
    else focusRangeEntry();
  }

  function focusRangeEntry() {
    const entry = scope ? scopeHeading : rangeTabs[range];
    entry?.focus();
  }

  function switchRange(value: string) {
    if (scope || selecting || batchBusy || value === range || (value !== "all" && value !== "favorites")) return;
    range = value;
    window.scrollTo(0, 0);
  }

  /** Refresh progress after return, preserving the originating row if the sort reorders it. */
  export async function refreshSilent(origin?: ShelfOrigin) {
    try {
      const revision = groupRevision;
      const loaded = await listLibraryShelf();
      if (revision !== groupRevision) return;
      const target = origin && active ? findOpenTrigger(origin) : null;
      const offset = target?.getBoundingClientRect().top;
      const focusWasOnTarget = document.activeElement === target;
      const scrollY = window.scrollY;
      applyShelf(loaded);
      if (origin && origin.area === "catalog" && offset !== undefined && focusWasOnTarget) {
        await tick();
        if (!active) return;
        const next = findOpenTrigger(origin);
        if (document.activeElement === target || document.activeElement === document.body) {
          if (!next) {
            focusRangeEntry();
          } else if (window.scrollY === scrollY) {
            window.scrollBy({ top: next.getBoundingClientRect().top - offset, behavior: "instant" as ScrollBehavior });
            next.focus({ preventScroll: true });
          }
        }
      }
    } catch {
      // Keep cached books intact on background refresh failure
    }
  }

  $effect(() => {
    if (!active) {
      sortMenuOpen = false;
      recentDrawerOpen = false;
      cancelHold();
      if (selecting) exitSelection();
    }
  });

  $effect(() => {
    if (selection.size === selectedBooks.length) return;
    setSelection(selectedBooks);
  });

  function closeSelectionSearch() {
    searchToggle?.focus({ preventScroll: true });
    selectionSearchOpen = false;
  }

  async function toggleSelectionSearch() {
    if (selectionSearchOpen) {
      closeSelectionSearch();
    } else {
      selectionSearchOpen = true;
      await tick();
      if (selecting && selectionSearchOpen) searchInput?.focus({ preventScroll: true });
    }
  }

  function clearSearchFromInput() {
    searchQuery = "";
    (searchOpen ? searchInput : searchToggle)?.focus({ preventScroll: true });
  }

  function enterSelection(book?: LibraryBook, trigger?: HTMLElement) {
    if (!selecting) {
      selectionOrigin = trigger;
      onSelectingChange(true);
    }
    selecting = true;
    if (book && filteredEntries.some((entry) => entry.book === book)) {
      selection = new Map(selection).set(book.id, shelfRegistration(book).registration);
    }
  }

  function exitSelection(restoreFocus = false) {
    selecting = false;
    selectionSearchOpen = false;
    onSelectingChange(false);
    selection = new Map();
    const origin = selectionOrigin;
    selectionOrigin = undefined;
    if (restoreFocus) {
      void tick().then(() => {
        if (active && !selecting) {
          (origin?.isConnected ? origin : selectionToggle)?.focus({ preventScroll: true });
        }
      });
    }
  }

  function isSelected(book: LibraryBook): boolean {
    return selection.get(book.id) === shelfRegistration(book).registration;
  }

  function setSelection(books: LibraryBook[]) {
    selection = new Map(books.map((book) => [book.id, shelfRegistration(book).registration]));
  }

  function selectBook(book: LibraryBook) {
    if (!filteredEntries.some((entry) => entry.book === book)) return;
    const next = new Map(selection);
    if (isSelected(book)) next.delete(book.id);
    else next.set(book.id, shelfRegistration(book).registration);
    selection = next;
  }

  function toggleSelectAll() {
    setSelection(allFilteredSelected ? [] : filteredEntries.map(({ book }) => book));
  }

  function cancelHold() {
    clearTimeout(holdTimer);
    press = undefined;
  }

  function startBookHold(book: LibraryBook, event: PointerEvent) {
    ignoreClick = undefined;
    if (selecting || !event.isPrimary || event.button !== 0 || event.pointerType === "mouse") return;
    cancelHold();
    const target = event.currentTarget as HTMLElement;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, target };
    holdTimer = setTimeout(() => {
      if (!active || !target.isConnected) return;
      ignoreClick = target;
      enterSelection(book, target);
    }, 420);
  }

  function checkHoldMovement(event: PointerEvent) {
    if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
      cancelHold();
    }
  }

  function endBookHold(event: PointerEvent) {
    if (press?.id === event.pointerId) cancelHold();
  }

  function selectFromContext(book: LibraryBook, event: MouseEvent | KeyboardEvent) {
    if (event instanceof KeyboardEvent && event.key !== "ContextMenu" &&
      !(event.shiftKey && event.key === "F10")) return;
    event.preventDefault();
    if (batchBusy) return;
    const target = event.currentTarget as HTMLElement;
    if (press?.target === target) {
      ignoreClick = target;
      cancelHold();
    }
    if (onBookMenu && (!(event instanceof PointerEvent) || event.pointerType !== "touch")) {
      const entry = filteredEntries.find((entry) => entry.book.id === book.id);
      if (!entry) return;
      const selected = isSelected(book);
      onBookMenu(event, [
        ...(selecting ? [] : [{ label: "打开阅读", select: () => handleOpenBook(entry, "catalog", target) }]),
        {
          label: selected ? "取消选中" : "选中此书",
          select: () => {
            if (selecting) selectBook(book);
            else enterSelection(book, target);
          },
        },
        { label: "编辑分类", select: () => openEditDialog(book), separate: true },
      ]);
      return;
    }
    enterSelection(book, target);
  }

  function handleCatalogClick(entry: ShelfEntry, event: MouseEvent) {
    const target = event.currentTarget as HTMLButtonElement;
    if (event.detail > 0 && ignoreClick === target) {
      ignoreClick = undefined;
      return;
    }
    if (selecting) {
      if (!batchBusy) selectBook(entry.book);
    } else {
      void handleOpenBook(entry, "catalog", target);
    }
  }

  async function handleOpenBook(entry: ShelfEntry, area: "catalog" | "recent", triggerEl?: HTMLElement) {
    const origin: ShelfOrigin = {
      id: entry.book.id,
      area,
      offset: triggerEl ? triggerEl.getBoundingClientRect().top : 0,
    };
    try {
      await onOpenReader(entry.book, origin, triggerEl);
    } catch (err) {
      notify(openFailureMessage(err));
    }
  }

  async function handleImport() {
    if (batchBusy) return;
    const report = await importLibraryBooks();
    if (!report) return;
    groupRevision++;
    books = report.books;
    onBooksUpdated?.(books);
    notify(report.failures.length ? `导入完成（${report.failures.length} 本未能识别）` : "已导入新书至书架");
  }

  async function handleBatchFavorite() {
    if (batchBusy || selectedBooks.length === 0) return;
    const targets = [...selectedBooks];
    const favorite = targets.some((book) => !book.favorite);
    let completed = 0;
    batchBusy = true;
    try {
      for (const book of targets) {
        books = await updateLibraryBookOrganization(book.id, { favorite });
        completed++;
      }
      exitSelection(true);
      notify(favorite ? `已收藏 ${completed} 册` : `已取消收藏 ${completed} 册`);
    } catch {
      setSelection(targets.slice(completed));
      notify(`已更新 ${completed} 册收藏状态，剩余未处理。请重试。`);
    } finally {
      batchBusy = false;
      onBooksUpdated?.(books);
    }
  }

  function openEditDialog(book: LibraryBook) {
    editBook = book;
    editFavorite = Boolean(book.favorite);
    editTagsText = (book.tags ?? []).join("\n");
    editSubjectsText = (book.subjects ?? []).join("\n");
    editSeriesText = (book.series ?? []).join("\n");
    editDialogOpen = true;
  }

  async function saveEditDialog(event: SubmitEvent) {
    event.preventDefault();
    if (!editBook) return;
    books = await updateLibraryBookOrganization(editBook.id, {
      favorite: editFavorite,
      tags: parseOrganizationField(editTagsText),
      subjects: parseOrganizationField(editSubjectsText),
      series: parseOrganizationField(editSeriesText),
    });
    onBooksUpdated?.(books);
    editDialogOpen = false;
    notify("已保存分类信息");
  }

  async function handleSetCover(book: LibraryBook) {
    const updated = await setLibraryBookCover(book.id);
    if (updated) {
      books = updated;
      coverRevision = { ...coverRevision, [book.id]: (coverRevision[book.id] ?? 0) + 1 };
      onBooksUpdated?.(books);
      notify("已更换封面");
    }
  }

  async function handleResetCover(book: LibraryBook) {
    books = await resetLibraryBookCover(book.id);
    coverRevision = { ...coverRevision, [book.id]: (coverRevision[book.id] ?? 0) + 1 };
    onBooksUpdated?.(books);
    editBook = books.find((item) => item.id === book.id) ?? book;
    notify("已恢复默认封面");
  }

  function requestBookConfirm(mode: "remove" | "delete") {
    if (batchBusy || selectedBooks.length === 0) return;
    confirmState = { open: true, mode, targets: [...selectedBooks] };
  }

  async function executeBookConfirm() {
    if (batchBusy) return;
    const { mode, targets } = confirmState;
    if (!targets.length) return;
    if (targets.some((target) => !selectedBooks.some((book) =>
      book.id === target.id && shelfRegistration(book).registration === shelfRegistration(target).registration))) {
      notify("选择已变化，请重新确认");
      return;
    }
    batchBusy = true;
    try {
      const result = await applyShelfRemoval(targets.map(({ id }) => id), mode);
      if (result.books) {
        groupRevision++;
        books = result.books;
        onBooksUpdated?.(books);
      }
      const verb = mode === "remove" ? "移出" : "删除";
      if (result.pendingRecovery) {
        exitSelection(true);
        notify(`已${verb} ${result.removedIds.length} 册；删除未完成，请重开应用恢复后再继续。`);
      } else if (result.remainingIds.length > 0) {
        setSelection(targets.filter((book) => result.remainingIds.includes(book.id)));
        notify(`已${verb} ${result.removedIds.length} 册，剩余未处理。请重试。`);
      } else {
        exitSelection(true);
        notify(`已${verb} ${result.removedIds.length} 册`);
      }
    } finally {
      batchBusy = false;
    }
  }

  function applyShelf(loaded: LibraryShelf) {
    books = loaded.books;
    grouping = loaded.grouping;
    if (scope && !grouping.groups.some((group) => group.id === scope)) {
      void leaveScope();
    }
    onBooksUpdated?.(books);
  }

  async function enterScope(id: string, trigger: HTMLButtonElement) {
    if (selecting || batchBusy) return;
    rootQuery = searchQuery;
    rootScroll = window.scrollY;
    rootOffset = trigger.getBoundingClientRect().top;
    scope = id;
    searchQuery = "";
    await tick();
    window.scrollTo(0, 0);
    scopeHeading?.focus({ preventScroll: true });
  }

  async function leaveScope(deleted = false) {
    const previous = scope;
    if (!previous) return;
    exitSelection();
    scope = undefined;
    searchQuery = rootQuery;
    await tick();
    window.scrollTo(0, rootScroll);
    const groupCard = pageEl?.querySelector<HTMLElement>(`[data-group-card="${CSS.escape(previous)}"]`);
    if (deleted || !groupCard) focusRangeEntry();
    else groupCard.focus({ preventScroll: true });
    if (groupCard) {
      // Remounted offscreen rows initially use an estimated height. Anchor to the
      // folder the reader actually opened after the viewport has laid out.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (!groupCard.isConnected || scope) return;
      const box = groupCard.getBoundingClientRect();
      if (rootOffset !== undefined) {
        window.scrollBy(0, box.top - rootOffset);
      } else if (box.top >= window.innerHeight || box.bottom <= 0) {
        groupCard.scrollIntoView({ block: "nearest" });
      }
    }
  }

  function openGroupDialog(kind: "manage" | "move", event: MouseEvent) {
    groupDialogTrigger = event.currentTarget as HTMLElement;
    groupDialog = kind;
    groupBatch = kind === "move" ? selectedBooks.map(shelfRegistration) : [];
    groupBatchInvalid = false;
    groupName = kind === "manage" ? (activeGroup?.name ?? "") : "";
    groupError = "";
    groupDialogOpen = true;
  }

  function closeGroupDialog(restoreFocus = true) {
    groupDialogOpen = false;
    const invalid = groupBatchInvalid;
    groupBatch = [];
    groupBatchInvalid = false;
    if (invalid) exitSelection(restoreFocus);
    else if (restoreFocus) void tick().then(() => groupDialogTrigger?.focus({ preventScroll: true }));
  }

  async function createFromMove() {
    if (!canMoveGroupBatch) return;
    groupDialog = "create";
    groupName = "";
    groupError = "";
    await tick();
    document.getElementById(`${componentId}-group-name`)?.focus();
  }

  function moveToGroup(groupId: string | null) {
    if (!canMoveGroupBatch) return;
    void applyGroupChange({ kind: "move", groupId, books: groupBatch });
  }

  function saveGroupDialog(event: SubmitEvent) {
    event.preventDefault();
    if (groupDialog === "manage" && activeGroup) {
      void applyGroupChange({ kind: "rename", id: activeGroup.id, name: groupName });
    } else if (groupDialog === "create" && canMoveGroupBatch) {
      void applyGroupChange({ kind: "createAndMove", name: groupName, books: groupBatch });
    }
  }

  async function applyGroupChange(change: ShelfGroupChange) {
    if (batchBusy) return;
    const focused = document.activeElement;
    groupError = "";
    batchBusy = true;
    try {
      grouping = await changeLibraryShelfGroups(change);
      groupRevision++;
      if (change.kind === "move" || change.kind === "createAndMove") {
        closeGroupDialog(false);
        exitSelection(true);
        const name = change.kind === "createAndMove"
          ? change.name.trim() : grouping.groups.find(({ id }) => id === change.groupId)?.name;
        notify(name ? `已将 ${change.books.length} 册移至「${name}」` : `已将 ${change.books.length} 册移出分组`);
      } else {
        closeGroupDialog();
        notify("已修改分组名称");
      }
    } catch (error) {
      groupError = error === "invalid-shelf-group"
        ? change.kind === "move" ? "分组或选择已失效，请重新选择。" : "请使用未重复的组名（1–60 字）。"
        : error === "stale-shelf-registration" ? "书架登记有变化，请取消后重新选择。"
        : "未能保存分组，请重试。";
      if ((change.kind === "move" || change.kind === "createAndMove") && error === "stale-shelf-registration") {
        groupBatchInvalid = true;
        void refreshSilent();
      }
    } finally {
      batchBusy = false;
      if (groupError) {
        void tick().then(() => {
          if (!groupDialogOpen) return;
          const target = groupBatchInvalid ? groupCancelButton : focused;
          if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
        });
      }
    }
  }

  async function requestGroupDelete() {
    closeGroupDialog(false);
    await tick();
    groupDeleteOpen = true;
  }

  async function deleteGroup(group: ShelfGroup) {
    batchBusy = true;
    try {
      grouping = await changeLibraryShelfGroups({ kind: "delete", id: group.id });
      groupRevision++;
      groupDeleteOpen = false;
      batchBusy = false;
      notify("已删除分组，书籍仍在全部藏书");
      await leaveScope(true);
    } catch {
      notify("未能删除分组，请重试");
      void tick().then(() => manageGroupButton?.focus());
    } finally {
      batchBusy = false;
    }
  }

  function formatDateBadge(dateStr: string | null | undefined): string {
    if (!dateStr) return "";
    return dateStr.slice(5).replace("-", "/");
  }

</script>

<svelte:window
  onpointermove={checkHoldMovement}
  onpointerup={endBookHold}
  onpointercancel={endBookHold}
  onblur={cancelHold}
/>

<main
  class="library-shell"
  class:selecting
  class:has-recent={recentEntries.length > 0}
  bind:this={pageEl}
  aria-label="书架"
  aria-busy={loading || batchBusy}
>
  {#if dragActive}
    <div class="drop-scrim glass-popover" role="status">松开鼠标，立即导入书籍至书架</div>
  {/if}
  <Tabs.Root value={range} onValueChange={switchRange}>
    <header class="shelf-header" role={selecting ? "group" : undefined} aria-label={selecting ? "批量选择" : undefined}>
      {#if scope}
        <div class="group-heading">
          <button type="button" class="scope-return" aria-label="返回全部藏书" disabled={batchBusy}
            onclick={() => void leaveScope()}>
            <ChevronLeft size={18} /> 全部藏书
          </button>
          <h1 bind:this={scopeHeading} tabindex="-1" title={activeGroup?.name}>{activeGroup?.name}</h1>
          {#if activeGroup && !selecting}
            <button type="button" class="icon-btn group-manage" aria-label="管理分组"
              title="改名或删除分组" bind:this={manageGroupButton}
              onclick={(event) => openGroupDialog("manage", event)}>
              <Pencil size={17} />
            </button>
          {/if}
        </div>
      {:else}
        <h1 class="visually-hidden">书架</h1>
      {/if}

      <div class="shelf-tools" class:root-tools={!scope}>
        {#if !scope}
          <Tabs.List class="range-tabs" aria-label="藏书范围" hidden={selecting}>
            {#each shelfRanges as [value, label] (value)}
              <Tabs.Trigger class="range-tab" {value} bind:ref={rangeTabs[value]} disabled={loading || batchBusy}>
                {label}
              </Tabs.Trigger>
            {/each}
          </Tabs.List>
        {/if}
        <div class="well-input search-pill" class:search-open={searchOpen} class:has-query={Boolean(searchQuery.trim())}>
          {#if selecting}
            <button
              type="button"
              class="icon-btn search-toggle"
              aria-label={searchOpen ? "收起搜索" : "展开搜索"}
              aria-expanded={searchOpen}
              aria-controls={searchFieldId}
              title={searchOpen ? "收起搜索" : "展开搜索"}
              bind:this={searchToggle}
              onclick={toggleSelectionSearch}
            >
              {#if searchOpen}<ChevronLeft size={18} />{:else}<Search size={17} />{/if}
            </button>
          {:else}
            <span class="search-mark" aria-hidden="true"><Search size={16} strokeWidth={1.8} /></span>
          {/if}
          <div class="search-field" id={searchFieldId} inert={!searchOpen}>
            <input
              type="search"
              aria-label="搜索书名、作者、标签或系列"
              placeholder={scope ? "搜索组内…" : "搜索藏书…"}
              bind:value={searchQuery}
              bind:this={searchInput}
            />
            {#if searchQuery}
              <button type="button" class="icon-btn clear-search" aria-label="清空搜索" onclick={clearSearchFromInput}>
                <X size={14} />
              </button>
            {/if}
          </div>
        </div>

        <div class="shelf-primary-action">
          {#if selecting}
            <div class="selection-scope">
              <button type="button" class="pill-btn select-all"
                disabled={loading || batchBusy || filteredEntries.length === 0}
                onclick={toggleSelectAll}
              >{allFilteredSelected ? "取消全选" : "全选"}</button>
              <span class="selection-count tabular" role="status">已选 {selectedBooks.length} 册</span>
            </div>
          {:else if !scope}
            <button type="button" class="accent-btn import-btn" aria-label="导入" title="导入书籍" onclick={handleImport}>
              <Plus size={16} />
              <span>导入</span>
            </button>
          {/if}
        </div>
      </div>

      <div class="shelf-sort-row">
        <div class="sort-strip" role="group" aria-label="书架排序" bind:this={sortStripEl}>
          {#each shelfSorts as [field, label, forward, reverse] (field)}
            {@const current = sort.field === field}
            {@const descending = (field !== "title" && field !== "author") !== sort.reversed}
            <button
              type="button"
              class="sort-option"
              aria-pressed={current}
              aria-describedby={current ? sortDirectionId : undefined}
              title={current ? (sort.reversed ? reverse : forward) : undefined}
              onclick={() => (sort = chooseShelfSort(sort, field))}
            >
              {label}
              <span class="sort-arrow" aria-hidden="true">
                {#if descending}<ArrowDown size={13} strokeWidth={2} />{:else}<ArrowUp size={13} strokeWidth={2} />{/if}
              </span>
            </button>
          {/each}
        </div>
        <div class="sort-compact">
          <DropdownMenu.Root bind:open={sortMenuOpen}>
            <DropdownMenu.Trigger class="pill-btn sort-menu-trigger" aria-describedby={sortDirectionId}>
              <ArrowDownUp size={16} aria-hidden="true" />
              排序
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content class="shelf-sort-menu" aria-label="书架排序"
                align="start" sideOffset={6} collisionPadding={12}>
                {#each shelfSorts as [field, label] (field)}
                  {@const current = sort.field === field}
                  {@const descending = (field !== "title" && field !== "author") !== sort.reversed}
                  <DropdownMenu.Item class={`shelf-sort-menu-item${current ? " current" : ""}`}
                    aria-describedby={current ? sortDirectionId : undefined}
                    onSelect={() => (sort = chooseShelfSort(sort, field))}>
                    {label}
                    {#if current}
                      {#if descending}<ArrowDown size={14} aria-hidden="true" />
                      {:else}<ArrowUp size={14} aria-hidden="true" />{/if}
                    {/if}
                  </DropdownMenu.Item>
                {/each}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
        <span id={sortDirectionId} class="visually-hidden" role="status">{sortDirection}</span>
        <div class="bar-controls">
          <button
            type="button"
            class="icon-btn shelf-layout-toggle"
            aria-label={layout === "grid" ? "清单列表" : "封面网格"}
            title={layout === "grid" ? "切换清单列表" : "切换封面网格"}
            onclick={() => (layout = layout === "grid" ? "list" : "grid")}
          >
            {#if layout === "grid"}<LayoutGrid size={17} />{:else}<List size={17} />{/if}
          </button>

          <button
            type="button"
            class="select-trigger"
            class:icon-btn={!selecting}
            class:accent-btn={selecting}
            aria-label={selecting ? "退出选择" : "选择"}
            title={selecting ? "完成选择" : "选择书籍"}
            disabled={loading || batchBusy}
            bind:this={selectionToggle}
            onclick={() => selecting ? exitSelection(true) : enterSelection()}
          >
            {#if selecting}完成{:else}<SquareCheckBig size={18} />{/if}
          </button>
        </div>
      </div>
    </header>

    {#if selecting}
      <div class="shelf-actions glass-island" role="group" aria-label="选中书籍操作">
        <div class="selection-options">
          {#if selectedBooks.length === 0}
            <span class="selection-hint">点按书籍，可选多册</span>
          {:else}
            <button type="button" class="shelf-action group-action" aria-label="分组到" disabled={batchBusy}
              onclick={(event) => openGroupDialog("move", event)}>
              <FolderInput size={17} />
              <span>分组到</span>
            </button>
            <button type="button" class="shelf-action" disabled={batchBusy} onclick={handleBatchFavorite}>
              <Heart size={17} />
              <span>{favoriteLabel}</span>
            </button>
            {#if singleBook}
              <button type="button" class="shelf-action" aria-label="换封面" disabled={batchBusy} onclick={() => void handleSetCover(singleBook!)}>
                <Image size={17} />
                <span>封面</span>
              </button>
              <button type="button" class="shelf-action" aria-label="编辑信息" disabled={batchBusy} onclick={() => openEditDialog(singleBook!)}>
                <Tag size={17} />
                <span>编辑</span>
              </button>
            {/if}
            <button type="button" class="shelf-action" disabled={batchBusy} onclick={() => requestBookConfirm("remove")}>
              <X size={17} />
              <span>移出</span>
            </button>
            <button type="button" class="shelf-action danger" disabled={batchBusy} onclick={() => requestBookConfirm("delete")}>
              <Trash2 size={17} />
              <span>删除</span>
            </button>
          {/if}
        </div>
      </div>
    {/if}

    {#if searchQuery.trim()}
      <div class="search-feedback">
        <button type="button" class="search-chip" onclick={clearSearchFromInput}>
          <span>搜索：{searchQuery.trim()}</span>
          <X size={13} />
        </button>
      </div>
    {/if}

    {#if statusMessage}
      <div class="toast-banner glass-island" role="status">{statusMessage}</div>
    {/if}

    {#if !selecting && recentEntries.length}
      <RecentReadingDrawer
        bind:this={recentDrawer}
        entries={recentEntries}
        bind:open={recentDrawerOpen}
        bind:scrollX={recentScroll}
        {coverRevision}
        {pendingCoverSource}
        onRead={(entry, trigger) => void handleOpenBook(entry, "recent", trigger)}
      />
    {/if}

    {#if scope}
      <section class="shelf-section" aria-label={activeGroup?.name}>
        {@render shelfResults()}
      </section>
    {:else}
      {#each shelfRanges as [value] (value)}
        <Tabs.Content {value} class="shelf-section" tabindex={!slots.length || searchQuery.trim() ? 0 : -1}>
          {#if range === value}{@render shelfResults()}{/if}
        </Tabs.Content>
      {/each}
    {/if}
  </Tabs.Root>

  {#snippet shelfResults()}
    {#if searchQuery.trim()}
      <div class="section-head">
        <h2>搜索结果</h2>
        <span class="section-hint tabular">{filteredEntries.length} / {scopedEntries.length} 册</span>
      </div>
    {/if}

    {#if loading && books.length === 0}
      <div class="empty-shelf">正在整理书房藏书…</div>
    {:else if loadFailed && filteredEntries.length === 0}
      <div class="empty-shelf">
        <p>未能读取本地书架，请检查资料目录状态后重试。</p>
        <button type="button" class="pill-btn" onclick={() => void loadShelf(false)}>重新加载</button>
      </div>
    {:else if slots.length === 0}
      <div class="empty-shelf">
        {#if searchQuery.trim()}
          <p>没有符合当前条件的书籍。</p>
          <button type="button" class="pill-btn" onclick={clearSearchFromInput}>
            {scope ? "显示组内所有书籍" : range === "favorites" ? "显示全部收藏" : "显示全部藏书"}
          </button>
        {:else if activeGroup}
          <p>这个分组还没有书籍。</p>
          <p class="section-hint">在书架上选书，再点「分组到」。</p>
        {:else if range === "favorites"}
          <p>还没有收藏的书籍。</p>
          <p class="section-hint">在全部藏书选书，再点「收藏」。</p>
        {:else}
          <p>书架还没有藏书。</p>
        {/if}
      </div>
    {:else if layout === "grid"}
      <div
        class="book-grid shelf-catalog"
        data-density={uiPrefs.state.shelfDesktopDensity}
        style:--shelf-mobile-cols={uiPrefs.state.shelfMobileColumns}
      >
        {#each slots as slot, idx (slot.id)}
          {#if slot.kind === "group"}
            {@render folderSlot(slot, false)}
          {:else}
            {@const entry = slot.entry}
            {@const percent = entry.fact?.percent ?? null}
            {@const coverStatus = [entry.book.favorite && "已收藏", percent !== null && percent > 0 && `阅读进度 ${percent}%`].filter(Boolean).join("，")}
            {@const coverStatusId = `shelf-cover-status-${entry.book.id}`}
            <article class="book-card">
              <div class="book-cover-hit">
                <button
                  type="button"
                  class="book-open-trigger"
                  disabled={loading || batchBusy}
                  aria-pressed={selecting ? isSelected(entry.book) : undefined}
                  data-shelf-area="catalog"
                  data-shelf-open={entry.book.id}
                  data-book-id={entry.book.id}
                  aria-label={entry.book.title}
                  aria-describedby={coverStatus ? coverStatusId : undefined}
                  title={entry.book.title}
                  onclick={(e) => handleCatalogClick(entry, e)}
                  onpointerdown={(e) => startBookHold(entry.book, e)}
                  oncontextmenu={(e) => selectFromContext(entry.book, e)}
                  onkeydown={(e) => selectFromContext(entry.book, e)}
                >
                  <BookCover
                    book={entry.book}
                    index={idx}
                    {percent}
                    shelfShadow
                    showFavorite={!uiPrefs.state.shelfShowMeta}
                    coverRevision={coverRevision[entry.book.id] ?? 0}
                  />
                  {#if coverStatus}<span id={coverStatusId} hidden>{coverStatus}</span>{/if}
                  <span class="cover-focus-cue" aria-hidden="true"><ChevronRight size={16} /></span>
                  {#if selecting}
                    <span class="book-selection-mark" aria-hidden="true">
                      {#if isSelected(entry.book)}<Check size={16} strokeWidth={2.5} />{/if}
                    </span>
                  {/if}
                </button>
              </div>
              {#if uiPrefs.state.shelfShowMeta}
                <div class="book-info">
                  <div class="book-title">{entry.book.title}</div>
                  <div class="book-author">
                    {#if entry.book.favorite}<Heart size={11} fill="currentColor" aria-label="已收藏" />{/if}
                    <span>{entry.author || "佚名"}</span>
                  </div>
                </div>
              {/if}
            </article>
          {/if}
        {/each}
      </div>
    {:else}
      <div class="book-list shelf-catalog">
        {#each slots as slot, idx (slot.id)}
          {#if slot.kind === "group"}
            {@render folderSlot(slot, true)}
          {:else}
            {@const entry = slot.entry}
            <div class="book-list-row">
              <button
                type="button"
                class="list-open-trigger"
                disabled={loading || batchBusy}
                aria-pressed={selecting ? isSelected(entry.book) : undefined}
                data-shelf-area="catalog"
                data-shelf-open={entry.book.id}
                data-book-id={entry.book.id}
                title={entry.book.title}
                onclick={(e) => handleCatalogClick(entry, e)}
                onpointerdown={(e) => startBookHold(entry.book, e)}
                oncontextmenu={(e) => selectFromContext(entry.book, e)}
                onkeydown={(e) => selectFromContext(entry.book, e)}
              >
                <div class="list-thumb">
                  <BookCover
                    book={entry.book}
                    index={idx}
                    compact
                    shelfShadow
                    coverRevision={coverRevision[entry.book.id] ?? 0}
                  />
                </div>
                <div class="list-main">
                  <div class="list-title">{entry.book.title}</div>
                  <div class="list-sub">
                    <span>{entry.author || "佚名"}</span>
                    {#if entry.book.tags?.length}
                      <span class="list-tags">· {entry.book.tags.slice(0, 3).join(" / ")}</span>
                    {/if}
                  </div>
                </div>
                <div class="list-stats tabular">
                  {#if entry.fact?.percent != null}
                    <span class="list-percent">{entry.fact.percent}%</span>
                  {/if}
                  {#if entry.fact?.lastReadDate}
                    <span class="list-date">{formatDateBadge(entry.fact.lastReadDate)}</span>
                  {/if}
                </div>
                {#if selecting}
                  <span class="book-selection-mark" aria-hidden="true">
                    {#if isSelected(entry.book)}<Check size={16} strokeWidth={2.5} />{/if}
                  </span>
                {/if}
              </button>
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  {/snippet}
</main>

{#snippet folderSlot(slot: FolderSlot, list: boolean)}
  <button type="button"
    class:book-list-row={list} class:book-card={!list}
    class="folder-slot" data-group-card={slot.group.id}
    aria-label={`${slot.group.name} ${slot.count} 册`} title={slot.group.name}
    disabled={loading || batchBusy || selecting} onclick={(event) => void enterScope(slot.group.id, event.currentTarget)}>
    <div class:list-thumb={list} class="folder-thumb">
      <ShelfFolderPreview covers={slot.covers} revisions={coverRevision} />
    </div>
    <div class:list-main={list} class:book-info={!list} class="folder-label">
      <div class:list-title={list} class:book-title={!list}>{slot.group.name}</div>
      <div class:list-sub={list} class:book-author={!list}>{slot.count} 册</div>
    </div>
    {#if list}<ChevronRight size={16} />
    {:else}<span class="cover-focus-cue" aria-hidden="true"><ChevronRight size={16} /></span>{/if}
  </button>
{/snippet}

{#snippet cancelGroupDialog()}
  <button type="button" class="pill-btn" bind:this={groupCancelButton} disabled={batchBusy}
    onclick={() => closeGroupDialog()}>取消</button>
{/snippet}

<Dialog.Root bind:open={groupDialogOpen}>
  <Dialog.Portal>
    <Dialog.Overlay class="atha-dialog-overlay" />
    <Dialog.Content class="atha-dialog-content edit-dialog group-dialog"
      onCloseAutoFocus={(event) => event.preventDefault()}
      onEscapeKeydown={(event) => { event.preventDefault(); if (!batchBusy) closeGroupDialog(); }}
      onInteractOutside={(event) => { event.preventDefault(); if (!batchBusy) closeGroupDialog(); }}>
      <Dialog.Title class="dialog-heading">
        {groupDialog === "create" ? "新建分组" : groupDialog === "manage" ? "管理分组" : "书籍分组"}
      </Dialog.Title>
      {#if groupDialog === "move"}
        <Dialog.Description class="dialog-sub">已选 {groupBatch.length} 册</Dialog.Description>
        <div class="group-destinations">
          <button type="button" class="group-destination new-group" disabled={!canMoveGroupBatch}
            onclick={createFromMove}><Plus size={18} /> 新建分组</button>
          {#each grouping.groups as group (group.id)}
            <button type="button" class="group-destination"
              disabled={!canMoveGroupBatch || groupBatch.every(({ id }) => members.get(id) === group.id)}
              onclick={() => moveToGroup(group.id)}>
              <Folder size={18} /><span>{group.name}</span><ChevronRight size={16} />
            </button>
          {/each}
          {#if groupBatch.some(({ id }) => members.has(id))}
            <button type="button" class="group-destination" disabled={!canMoveGroupBatch} onclick={() => moveToGroup(null)}>
              <X size={18} /> 移出分组
            </button>
          {/if}
        </div>
        {#if groupError}<p class="group-error" role="alert">{groupError}</p>{/if}
        <div class="edit-actions group-dialog-actions">
          {@render cancelGroupDialog()}
        </div>
      {:else}
        <form class="edit-form" onsubmit={saveGroupDialog}>
          <label class="field-block">
            <span>分组名称</span>
            <input id={`${componentId}-group-name`} type="text" bind:value={groupName}
              maxlength="120" disabled={batchBusy || groupBatchInvalid} />
          </label>
          {#if groupError}<p class="group-error" role="alert">{groupError}</p>{/if}
          <div class="edit-actions group-dialog-actions">
            {#if groupDialog === "manage"}
              <button type="button" class="pill-btn group-secondary group-delete" disabled={batchBusy} onclick={requestGroupDelete}>
                删除分组
              </button>
            {/if}
            {@render cancelGroupDialog()}
            <button type="submit" class="accent-btn"
              disabled={batchBusy || !groupName.trim() || (groupDialog === "create" && !canMoveGroupBatch)}>
              {groupDialog === "create" ? "新建并移入" : "保存"}
            </button>
          </div>
        </form>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

{#if activeGroup}
  <ConfirmDialog bind:open={groupDeleteOpen} title="删除分组？"
    description={`「${activeGroup.name}」中的书将变为未分组，书籍和阅读进度都会保留。`}
    confirmLabel="删除分组" destructive
    onCancel={() => void tick().then(() => manageGroupButton?.focus())}
    onConfirm={() => activeGroup && deleteGroup(activeGroup)}
  />
{/if}

<Dialog.Root bind:open={editDialogOpen}>
  <Dialog.Portal>
    <Dialog.Overlay forceMount>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen}
          <div {...props} class="atha-dialog-overlay" transition:fade={{ duration: 160 }}></div>
        {/if}
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content forceMount>
      {#snippet child({ props, open: isOpen })}
        {#if isOpen && editBook}
          <div
            {...props}
            class="atha-dialog-content edit-dialog"
            transition:scale={{ start: 0.96, duration: 200, easing: cubicOut }}
          >
            <Dialog.Title class="dialog-heading">编辑分类 · {editBook.title}</Dialog.Title>
            <Dialog.Description class="dialog-sub">
              每行填写一个条目。书架搜索可以找到这些信息。
            </Dialog.Description>
            <form class="edit-form" onsubmit={saveEditDialog}>
              <div class="edit-switch-row">
                <label for="edit-fav-switch">收藏书籍</label>
                <Switch.Root id="edit-fav-switch" bind:checked={editFavorite} class="atha-switch">
                  <Switch.Thumb class="atha-switch-thumb" />
                </Switch.Root>
              </div>
              <label class="field-block">
                <span>标签（每行一个）</span>
                <textarea rows="3" bind:value={editTagsText} placeholder="例如：精读"></textarea>
              </label>
              <label class="field-block">
                <span>主题</span>
                <textarea rows="2" bind:value={editSubjectsText} placeholder="例如：数字人文"></textarea>
              </label>
              <label class="field-block">
                <span>系列</span>
                <textarea rows="2" bind:value={editSeriesText} placeholder="例如：现代书房论集"></textarea>
              </label>
              <div class="edit-actions">
                {#if editBook.hasCustomCover}
                  <button type="button" class="pill-btn" onclick={() => void handleResetCover(editBook!)}>
                    <RotateCcw size={14} /> 恢复默认封面
                  </button>
                {/if}
                <button type="button" class="pill-btn" onclick={() => (editDialogOpen = false)}>
                  取消
                </button>
                <button type="submit" class="accent-btn">保存更改</button>
              </div>
            </form>
          </div>
        {/if}
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<ConfirmDialog
  bind:open={confirmState.open}
  title={confirmState.mode === "remove" ? "将书籍移出书架？" : "彻底删除本地阅读数据？"}
  description={confirmState.mode === "remove"
    ? `从书架移出${confirmTarget}，保留对话消息和历史快照。`
    : `删除${confirmTarget}及本机的阅读进度、书签和排版设置。对话和历史快照仍保留。`}
  confirmLabel={confirmState.mode === "remove" ? "移出书架" : "删除本地数据"}
  destructive={confirmState.mode === "delete"}
  onConfirm={executeBookConfirm}
/>

<style>
  .library-shell {
    padding: 36px 40px 96px 248px;
    max-width: 1480px;
    margin: 0 auto;
    min-height: 100vh;
  }

  .drop-scrim {
    position: fixed;
    inset: 24px;
    z-index: 95;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xl);
    font-size: 16px;
    font-weight: 600;
    color: var(--ink-primary);
    pointer-events: none;
  }

  .shelf-header {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-bottom: 18px;
  }

  .library-shell.selecting .shelf-header {
    position: sticky;
    top: var(--app-safe-area-top);
    z-index: 30;
    background: var(--bg-canvas);
  }

  .group-heading,
  .shelf-tools,
  .shelf-sort-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }

  .group-heading h1 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-family: var(--font-serif);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.025em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .group-heading h1:focus { outline: none; }

  .scope-return {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 44px;
    flex: none;
    padding-inline-end: 8px;
    color: var(--accent);
    font-size: 14px;
    font-weight: 600;
  }

  .group-manage {
    min-width: 44px;
    min-height: 44px;
    background: var(--bg-well);
  }

  .folder-slot { min-width: 0; min-height: 44px; text-align: start; }
  .folder-slot.book-card { content-visibility: visible; gap: 11px; padding: 0; }
  .folder-slot.book-list-row { gap: 16px; }
  .folder-slot.book-list-row > :global(svg) { color: var(--ink-muted); flex: none; }
  .folder-thumb:not(.list-thumb) { width: 100%; padding: 2px 6px 13px; }
  .folder-label { min-width: 0; }
  .folder-slot:hover:not(:disabled) .folder-label { color: var(--accent); }

  .group-destinations {
    margin: 12px -4px;
    max-height: min(44dvh, 320px);
    overflow-y: auto;
    padding: 4px;
    display: grid;
    gap: 4px;
  }

  .group-destination {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 0 12px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    text-align: start;
  }

  .group-destination span { flex: 1; overflow-wrap: anywhere; }
  .group-destination :global(svg) { flex: none; }
  .group-destination:hover:not(:disabled) { background: var(--bg-well-hover); }
  .new-group { color: var(--accent); }

  .group-action { color: var(--accent); }

  .group-dialog { max-width: 420px; }
  .group-dialog .edit-form { margin-top: 12px; }
  .group-dialog :global(.dialog-sub) { margin: 0; }
  .field-block input {
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    color: var(--ink-primary);
    background: var(--bg-well);
    font-size: 16px;
  }

  .group-dialog-actions { gap: 8px; }
  .group-dialog-actions button { min-height: 44px; }
  .group-secondary { margin-right: auto; }
  .group-delete, .group-error { color: var(--danger); }
  .group-error { margin: 0; font-size: 13px; }

  :global(.range-tabs:not([hidden])) {
    display: flex;
    flex: none;
    gap: 4px;
  }

  :global(.range-tab) {
    min-width: 44px;
    min-height: 44px;
    padding-inline: 6px;
    border-radius: var(--radius-xs);
    color: var(--ink-secondary);
    font-size: 15px;
    font-weight: 500;
    white-space: nowrap;
  }

  :global(.range-tab:hover:not(:disabled)) { color: var(--ink-primary); }

  :global(.range-tab[aria-selected="true"]) {
    color: var(--accent);
    font-weight: 700;
  }

  .shelf-tools :global(.range-tab:focus-visible:not(:active)) {
    --control-focus-fill: var(--focus-cue);
    color: var(--focus-cue-ink) !important;
  }

  .shelf-primary-action {
    display: flex;
    flex: none;
    justify-content: flex-end;
    margin-inline-start: auto;
  }

  .root-tools { --shelf-search-width: calc(100% - 220px); }

  @media (min-width: 640px) {
    .root-tools { --shelf-search-width: min(440px, calc(100% - 304px)); }

    .library-shell:not(.selecting) .root-tools :global(.range-tabs),
    .library-shell:not(.selecting) .root-tools .shelf-primary-action {
      flex: 1 0 144px;
    }
  }

  .search-pill {
    /* The search field changes width without moving the rows below it. */
    flex: 0 1 auto;
    width: 44px;
    min-width: 0;
    display: flex;
    align-items: center;
    height: 44px;
  }

  .search-pill.search-open { width: var(--shelf-search-width, 100%); }

  .search-pill:focus-within {
    background: var(--bg-well-hover);
    box-shadow: none;
  }

  .search-mark,
  .search-toggle,
  .clear-search {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 44px;
    height: 44px;
    color: var(--ink-secondary);
  }

  .search-pill.has-query:not(.search-open) .search-toggle {
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .search-field {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    opacity: 0;
    overflow: hidden;
  }

  .search-open .search-field { opacity: 1; }

  .search-field input {
    flex: 1;
    min-width: 0;
    height: 44px;
    padding: 0 8px 0 0;
    font-size: 14px;
  }

  .search-field input::placeholder { color: var(--ink-muted); }
  .search-field input::-webkit-search-cancel-button { appearance: none; }

  @media (prefers-reduced-motion: no-preference) {
    .search-pill {
      transition: width 180ms var(--ease-smooth), background-color 180ms var(--ease-smooth);
    }
    .search-field { transition: opacity 150ms var(--ease-smooth); }
  }

  .bar-controls,
  .selection-scope {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
  }

  .selection-scope { white-space: nowrap; }

  .shelf-layout-toggle,
  .select-trigger,
  .select-all,
  .import-btn {
    min-width: 44px;
    min-height: 44px;
  }

  .shelf-layout-toggle,
  .select-trigger.icon-btn {
    background: var(--bg-well);
  }

  .shelf-layout-toggle:hover:not(:disabled),
  .select-trigger.icon-btn:hover:not(:disabled) {
    background: var(--bg-well-hover);
  }

  .select-trigger { width: 44px; padding-inline: 0; }
  .select-all { padding-inline: 10px; }

  .shelf-sort-row { container-type: inline-size; }

  .sort-strip {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 4px;
    min-width: 0;
    overflow-x: auto;
    padding: 1px 2px 2px;
    scroll-padding-inline: 2px;
    scrollbar-width: thin;
  }

  .sort-compact { display: none; flex: 1; min-width: 0; }

  @container (max-width: 319px) {
    .sort-strip { display: none; }
    .sort-compact { display: block; }
  }

  .sort-compact :global(.sort-menu-trigger) {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    gap: 6px;
  }

  :global(.shelf-sort-menu) {
    min-width: 148px;
    padding: 6px;
    outline: none;
    border-radius: var(--radius-sm);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-popover);
    color: var(--ink-primary);
  }

  :global(.shelf-sort-menu-item) {
    display: flex;
    min-height: 44px;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    border-radius: var(--radius-xs);
    font-size: 14px;
    cursor: pointer;
  }

  :global(.shelf-sort-menu-item.current) {
    background: var(--accent-soft);
    color: var(--accent);
  }

  :global(.shelf-sort-menu-item[data-highlighted]) {
    background: var(--focus-fill);
    color: var(--ink-primary);
  }

  .sort-option {
    position: relative;
    display: inline-flex;
    justify-content: center;
    align-items: center;
    gap: 4px;
    flex: none;
    min-width: 44px;
    min-height: 44px;
    padding-inline: 8px;
    border-radius: var(--radius-xs);
    color: var(--ink-secondary);
    font-size: 14px;
    font-weight: 550;
    white-space: nowrap;
  }

  .sort-option:hover { color: var(--ink-primary); }
  .sort-option[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }

  .sort-arrow {
    display: inline-flex;
    visibility: hidden;
  }

  .sort-option[aria-pressed="true"] .sort-arrow { visibility: visible; }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .search-feedback {
    margin-bottom: 20px;
  }

  .search-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    max-width: 100%;
    padding: 0 12px;
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 12.5px;
    font-weight: 500;
  }

  .search-chip span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .search-chip :global(svg) { flex: none; }

  .shelf-section {
    margin-top: 28px;
  }

  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 16px;
  }

  .section-head h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .section-hint {
    font-size: 12.5px;
    color: var(--ink-muted);
  }

  .book-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
    gap: 28px 24px;
  }

  @media (min-width: 900px) {
    .book-grid[data-density="comfortable"] {
      grid-template-columns: repeat(auto-fill, minmax(188px, 1fr));
    }

    .book-grid[data-density="compact"] {
      grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    }
  }

  .book-card {
    content-visibility: auto;
    contain-intrinsic-size: 280px;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .book-cover-hit {
    position: relative;
  }

  .book-open-trigger {
    display: grid;
    align-content: start;
    width: 100%;
    min-height: 44px;
    text-align: left;
    transition: transform 240ms var(--ease-spring);
  }

  .book-cover-hit:hover .book-open-trigger:not([aria-pressed]) {
    transform: translateY(-4px);
  }

  .book-open-trigger,
  .list-open-trigger {
    user-select: none;
    -webkit-touch-callout: none;
  }

  .book-open-trigger,
  .folder-slot.book-card {
    position: relative;
    /* Artwork covers the button; a fill here would read as an edge around the cover. */
    --control-focus-fill: transparent;
    --control-press-fill: transparent;
  }
  .list-open-trigger[aria-pressed="true"] { background: var(--accent-soft); }

  .list-open-trigger[aria-pressed] { border-radius: var(--radius-sm); }

  .cover-focus-cue {
    display: none;
    position: absolute;
    z-index: 1;
    inset: 8px 8px auto auto;
    width: 26px;
    height: 26px;
    border-radius: var(--radius-pill);
    place-items: center;
    background: var(--focus-cue);
    color: var(--focus-cue-ink);
    forced-color-adjust: none;
    pointer-events: none;
  }

  :is(:focus-visible, :active) > .cover-focus-cue { display: grid; }
  :active > .cover-focus-cue { background: var(--press-fill); color: var(--ink-primary); }

  .book-selection-mark {
    width: 26px;
    height: 26px;
    display: inline-grid;
    flex: none;
    place-items: center;
    border-radius: 50%;
    background: var(--ink-secondary);
    color: var(--bg-surface);
  }

  .book-open-trigger .book-selection-mark {
    position: absolute;
    top: 8px;
    left: 8px;
  }

  [aria-pressed="true"] > .book-selection-mark {
    background: var(--accent);
    color: var(--accent-ink);
  }

  @media (forced-colors: active) {
    .book-selection-mark {
      forced-color-adjust: none;
      background: GrayText;
      color: Canvas;
    }
    [aria-pressed="true"] > .book-selection-mark { background: ButtonText; color: ButtonFace; }
  }

  .book-info {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .book-title {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.38;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .book-author {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .book-author :global(svg) { flex: none; color: var(--accent); }
  .book-author span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .book-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .book-list-row {
    content-visibility: auto;
    contain-intrinsic-size: 76px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: var(--radius-md);
    transition: background-color 160ms var(--ease-smooth);
  }

  .book-list-row:hover {
    background: var(--bg-well);
  }

  .list-open-trigger {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    min-height: 44px;
    gap: 16px;
    text-align: left;
  }

  .list-thumb {
    width: 44px;
    flex: none;
  }

  .list-main {
    flex: 1;
    min-width: 0;
  }

  .list-title {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .list-sub {
    font-size: 12.5px;
    color: var(--ink-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .list-tags {
    color: var(--ink-muted);
  }

  .list-stats {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 12.5px;
    color: var(--ink-muted);
  }

  .list-percent {
    color: var(--accent);
    font-weight: 600;
  }

  .empty-shelf {
    padding: 56px 24px;
    text-align: center;
    color: var(--ink-secondary);
    background: var(--bg-surface);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-xs);
  }

  .toast-banner {
    position: fixed;
    top: 20px;
    left: 50%;
    translate: -50% 0;
    z-index: 60;
    pointer-events: none;
    width: max-content;
    max-width: calc(100vw - 32px);
    overflow-wrap: anywhere;
    padding: 10px 20px;
    border-radius: var(--radius-pill);
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-primary);
  }

  .shelf-actions {
    position: fixed;
    z-index: 42;
    left: max(248px, calc((100vw - 1480px) / 2 + 248px));
    bottom: calc(24px + var(--app-safe-area-bottom));
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 10px;
    border-radius: var(--radius-lg);
    background: var(--bg-glass-strong);
  }

  .selection-count {
    color: var(--ink-secondary);
    font-size: 13px;
    font-weight: 600;
  }

  .selection-hint {
    padding: 0 8px;
    color: var(--ink-secondary);
    font-size: 13px;
    white-space: nowrap;
  }

  .selection-options {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .shelf-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 44px;
    min-width: 44px;
    padding: 0 9px;
    border-radius: var(--radius-md);
    font-size: 13px;
    white-space: nowrap;
  }

  .shelf-action:hover {
    background: var(--bg-well);
  }

  .shelf-action.danger {
    color: var(--danger);
  }

  :global(.atha-switch) {
    position: relative;
    width: 42px;
    height: 24px;
    border-radius: 999px;
    background: var(--bg-well-active);
    padding: 2px;
    transition: background-color 180ms var(--ease-smooth);
  }

  :global(.atha-switch[data-state="checked"]) {
    background: var(--accent);
  }

  :global(.atha-switch-thumb) {
    display: block;
    width: 20px;
    height: 20px;
    border-radius: 999px;
    background: #ffffff;
    box-shadow: var(--shadow-xs);
    transition: transform 200ms var(--ease-spring);
  }

  :global(.atha-switch[data-state="checked"] .atha-switch-thumb) {
    transform: translateX(18px);
  }

  .edit-dialog {
    left: 50%;
    top: 50%;
    transform: none;
    translate: -50% -50%;
  }

  :global(.dialog-heading) {
    margin: 0 0 6px;
    font-size: 18px;
    font-weight: 600;
  }

  :global(.dialog-sub) {
    margin: 0 0 18px;
    font-size: 13px;
    color: var(--ink-secondary);
  }

  .edit-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .edit-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    font-size: 14px;
    font-weight: 500;
  }

  .field-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-secondary);
  }

  .field-block textarea {
    width: 100%;
    padding: 10px 14px;
    border-radius: var(--radius-md);
    background: var(--bg-well);
    color: var(--ink-primary);
    resize: vertical;
  }

  .field-block textarea:focus {
    background: var(--bg-well-hover);
  }

  .edit-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 6px;
  }

  @media (max-width: 899px) {
    .library-shell {
      padding: 14px 16px var(--shell-mobile-content-tail);
    }

    .shelf-section { margin-top: 18px; }
    .toast-banner { top: auto; bottom: calc(82px + var(--app-safe-area-bottom)); }
    .shelf-action { min-width: 0; }
    .group-action.shelf-action { background: var(--accent-soft); }
    .sort-strip { gap: 2px; }
    .sort-option { gap: 2px; padding-inline: 5px; }

    .book-grid {
      grid-template-columns: repeat(var(--shelf-mobile-cols), minmax(0, 1fr));
      gap: 18px 12px;
    }

    .shelf-actions {
      inset-inline: 0;
      bottom: 0;
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      padding: 8px calc(10px + var(--app-safe-area-right)) calc(10px + var(--app-safe-area-bottom)) calc(10px + var(--app-safe-area-left));
    }

    .selection-options {
      width: 100%;
      justify-content: center;
      gap: 6px;
    }

    .shelf-action {
      flex: 1;
      flex-direction: column;
      gap: 3px;
      min-height: 48px;
      padding: 4px 2px;
      background: var(--bg-well);
    }

    .library-shell.has-recent {
      padding-bottom: calc(var(--shell-mobile-content-tail) + var(--shelf-recent-fab-offset));
    }
  }

  @media (max-width: 420px) {
    .root-tools { --shelf-search-width: calc(100% - 172px); }
    .library-shell.selecting .root-tools { --shelf-search-width: calc(100% - 128px); }
    .import-btn { width: 44px; padding-inline: 0; }
    .import-btn span { display: none; }
    .search-mark, .clear-search { flex-basis: 34px; min-width: 0; }
    .shelf-tools, .shelf-sort-row, .bar-controls { gap: 4px; }
    .sort-option { gap: 1px; padding-inline: 3px; font-size: 13px; }
    .sort-arrow :global(svg) { width: 11px; }
  }

</style>

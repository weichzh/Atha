import {
  arrange, itemKey, readArrangement, reconcile, setPinned, writeArrangement,
  type Arrangement, type ShelfItem, type Placement,
} from "../../shelf-arrangement.ts";
import { importFailureMessage, openFailureMessage, type LibraryBook } from "../../library.ts";
import { opensReaderInPlace } from "../../lib/data/reader-launch.ts";
import { browseShelf, groupShelf, indexShelf, recentShelf, type ShelfBrowseOrder } from "../../shelf-browse.ts";
import { readShelfReading } from "../../shelf-reading.ts";
import { readShelfSession, writeShelfSession } from "../../shelf-session.ts";
import { ShelfSelection } from "./shelf-selection.svelte.ts";
import { importLocalBooks, loadShelf, prepareReader } from "./shelf-actions.ts";
import type { BookOpeningOrigin } from "../reader/book-opening.ts";

export type EnterReader = (book: LibraryBook, manifest: string) => void;

export class ShelfState {
  private session = readShelfSession();
  private alive = true;
  private books = $state.raw<LibraryBook[]>([]);
  openingBook = $state.raw<LibraryBook | null>(null);
  openingOrigin = $state.raw<BookOpeningOrigin | null>(null);
  private opening = $state.raw<AbortController | null>(null);
  private entries = $state.raw<ReturnType<typeof indexShelf>>([]);
  loading = $state(true);
  failed = $state(false);
  importing = $state(false);
  notice = $state("");
  query = $state(this.session.query);
  searching = $state(Boolean(this.session.query));
  sorting = $state(false);
  order = $state<ShelfBrowseOrder>(this.session.sort);
  scroll = this.session.position.y;
  recentIndex = $state(0);
  canImport = importLocalBooks !== null;
  count = $derived(this.books.length);
  busy = $derived(this.importing || !!this.opening);
  recent = $derived(recentShelf(this.entries));
  current = $derived(this.recent[this.recentIndex] ?? this.recent[0]);
  private scope = $state(this.session.scope);
  private rootScroll = this.session.rootScroll ?? 0;
  private saved = $state.raw(readArrangement());
  private grouped = $derived.by(() => groupShelf(
    browseShelf(this.entries, "", { field: "added", reversed: false }), this.selection.grouping));
  private layout = $derived.by(() => {
    const next: Arrangement = {};
    const groups = this.grouped.groups.map(group => {
      const key = itemKey(group);
      next[key] = reconcile(group.entries, this.saved[key]);
      return { ...group, entries: arrange(group.entries, next[key]) };
    });
    const root = [...groups, ...this.grouped.loose];
    next.root = reconcile(root, this.saved.root);
    return { next, groups, root: arrange(root, next.root) };
  });
  group = $derived(this.layout.groups.find(group => group.id === this.scope));
  private location = $derived(this.group ? itemKey(this.group) : "root");
  private placements = $derived(this.layout.next[this.location]);
  manual = $derived(this.order.field === "manual" && !this.query.trim());
  items: ShelfItem[] = $derived(this.manual
    ? this.group?.entries ?? this.layout.root
    : browseShelf(this.group?.entries ?? this.entries, this.query, this.order, true));
  visibleCount = $derived(this.group || this.query.trim() ? this.items.length : this.count);
  pinned = $derived(new Set(this.manual ? this.placements.filter(p => p.pinned).map(p => p.key) : []));

  selection: ShelfSelection = new ShelfSelection(() => this.items, result => {
    const favorites = result.favorites;
    if (result.books) this.books = result.books;
    else if (favorites) this.books = this.books.map(book =>
      favorites.ids.has(book.id) ? { ...book, favorite: favorites.value } : book);
    if (result.books || favorites) {
      const current = this.current?.book.id;
      this.refreshReading();
      this.recentIndex = Math.max(0, this.recent.findIndex(entry => entry.book.id === current));
    }
    this.notice = result.message;
    this.persist(this.layout.next);
  });

  constructor(private enter: EnterReader) {}

  private persist(next: Arrangement) {
    if (JSON.stringify(this.saved) === JSON.stringify(next)) return;
    this.saved = next;
    try {
      writeArrangement(next);
    } catch {
      this.notice = "书架顺序仅在本次打开期间有效";
    }
  }

  private updateOrder(list: Placement[]) {
    this.persist({ ...this.layout.next, [this.location]: list });
  }

  togglePin() {
    const keys = new Set(this.selection.chosen.map(itemKey));
    this.updateOrder(setPinned(this.placements, keys, !this.allPinned));
    this.selection.back();
  }

  allPinned = $derived(this.selection.chosen.length > 0 &&
    this.selection.chosen.every(item => this.pinned.has(itemKey(item))));

  chooseOrder(order: ShelfBrowseOrder) {
    if (order.field !== "manual" && this.group) this.leaveGroup();
    this.order = order;
    this.sorting = false;
  }

  enterGroup(id: string) {
    if (this.selection.active || this.busy || this.sorting) return;
    this.rootScroll = this.scroll;
    this.scroll = 0;
    this.searching = false;
    this.query = "";
    this.scope = id;
  }

  leaveGroup() {
    this.scope = undefined;
    this.scroll = this.rootScroll;
    this.searching = false;
    this.query = "";
  }

  refreshReading() {
    this.recentIndex = 0;
    this.entries = indexShelf(this.books, readShelfReading(this.books));
  }

  async load() {
    this.loading = true;
    this.failed = false;
    this.notice = "";
    try {
      const { books, startup, grouping } = await loadShelf(() => this.alive);
      if (!this.alive) return;
      this.selection.grouping = grouping;
      this.books = books;
      this.refreshReading();
      this.persist(this.layout.next);
      if (this.scope && !this.group) this.leaveGroup();
      if (!startup) return;
      const book = books.find(item => item.id === startup.bookId);
      if (book) void this.open(book);
      else this.notice = "无法打开传入的文件，请重新导入";
    } catch {
      this.failed = true;
    } finally {
      this.loading = false;
    }
  }

  async add() {
    if (this.busy || !importLocalBooks) return;
    this.importing = true;
    this.notice = "";
    try {
      const report = await importLocalBooks();
      if (!report) return;
      this.books = report.books;
      this.refreshReading();
      this.persist(this.layout.next);
      if (report.imported.length) this.leaveGroup();
      if (report.failures.length) {
        this.notice = report.failures.length + " 本导入失败 · " + importFailureMessage(report.failures[0].code);
      } else {
        this.notice = report.imported.length ? "已导入 " + report.imported.length + " 本书" : "书籍已在书架中";
      }
    } catch (error) {
      this.notice = importFailureMessage(String(error));
    } finally {
      this.importing = false;
    }
  }

  async open(book: LibraryBook, origin: BookOpeningOrigin | null = null) {
    if (this.busy || this.sorting || this.selection.active) return;
    const request = new AbortController();
    this.openingBook = book;
    this.openingOrigin = origin;
    this.opening = request;
    this.notice = "";
    writeShelfSession({
      ...this.session, query: this.query, sort: this.order, scope: this.group?.id, rootScroll: this.rootScroll,
      position: { ...this.session.position, y: this.scroll },
    });
    try {
      const manifest = await prepareReader(book, request.signal);
      if (manifest && this.alive && !request.signal.aborted) {
        this.opening = null;
        this.enter(book, manifest);
      }
      if (request.signal.aborted && this.opening === request) this.opening = null;
    } catch (error) {
      this.notice = openFailureMessage(error);
      this.opening = null;
    }
  }

  back() {
    if (this.selection.saving) return true;
    if (this.opening) {
      this.opening.abort();
      if (opensReaderInPlace()) this.opening = null;
    } else if (this.importing) return true;
    else if (this.sorting) this.sorting = false;
    else if (this.selection.active) this.selection.back();
    else if (this.searching) {
      this.query = "";
      this.searching = false;
    } else if (this.group) this.leaveGroup();
    else return false;
    return true;
  }

  start() {
    writeShelfSession({ ...this.session, scope: undefined, rootScroll: undefined, query: "", position: { ...this.session.position, y: 0 } });
    void this.load();
  }

  dispose() {
    this.alive = false;
    this.opening?.abort();
  }
}

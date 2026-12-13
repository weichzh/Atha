import { importFailureMessage, openFailureMessage, type LibraryBook } from "../../library.ts";
import { opensReaderInPlace } from "../../lib/data/reader-launch.ts";
import { browseShelf, indexShelf, recentShelf, type ShelfBrowseOrder } from "../../shelf-browse.ts";
import { readShelfReading } from "../../shelf-reading.ts";
import { readShelfSession, writeShelfSession } from "../../shelf-session.ts";
import { importLocalBooks, loadShelf, prepareReader } from "./shelf-actions.ts";

export type EnterReader = (book: LibraryBook, manifest: string) => void;

export class ShelfState {
  private session = readShelfSession();
  private alive = true;
  private books = $state.raw<LibraryBook[]>([]);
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
  items = $derived(browseShelf(this.entries, this.query, this.order, true));

  constructor(private enter: EnterReader) {}

  refreshReading() {
    this.recentIndex = 0;
    this.entries = indexShelf(this.books, readShelfReading(this.books));
  }

  async load() {
    this.loading = true;
    this.failed = false;
    this.notice = "";
    try {
      const { books, startup } = await loadShelf(() => this.alive);
      if (!this.alive) return;
      this.books = books;
      this.refreshReading();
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
      if (report.imported.length) {
        this.query = "";
        this.searching = false;
      }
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

  async open(book: LibraryBook) {
    if (this.busy || this.sorting) return;
    const request = new AbortController();
    this.opening = request;
    this.notice = "";
    writeShelfSession({ ...this.session, query: this.query, sort: this.order, position: { ...this.session.position, y: this.scroll } });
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
    if (this.opening) {
      this.opening.abort();
      if (opensReaderInPlace()) this.opening = null;
    } else if (this.importing) return true;
    else if (this.sorting) this.sorting = false;
    else if (this.searching) {
      this.query = "";
      this.searching = false;
    } else return false;
    return true;
  }

  start() {
    writeShelfSession({ ...this.session, query: "", position: { ...this.session.position, y: 0 } });
    void this.load();
  }

  dispose() {
    this.alive = false;
    this.opening?.abort();
  }
}

import { shelfSorts, type ShelfLayout, type ShelfBrowseOrder, type ShelfRange } from "./shelf-browse.ts";

const shelfSessionKey = "atha.app.shelf.session.v1";
export type ShelfOrigin = {
  id: string;
  area: "catalog" | "recent";
  offset: number;
  horizontalOffset?: number;
  control?: "actions";
};
export type ShelfPosition = {
  y: number;
  recentX: number;
  sortX: number;
  anchor?: ShelfOrigin;
  focus?: ShelfOrigin;
};
export type ShelfSession = {
  query: string;
  range: ShelfRange;
  scope?: string;
  rootQuery?: string;
  rootScroll?: number;
  rootOffset?: number;
  sort: ShelfBrowseOrder;
  layout: ShelfLayout;
  position: ShelfPosition;
};

export function emptyShelfPosition(): ShelfPosition {
  return { y: 0, recentX: 0, sortX: 0 };
}

const coordinate = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
function readOrigin(value: unknown): ShelfOrigin | undefined {
  if (!value || typeof value !== "object") return;
  const { id, area, offset, horizontalOffset, control } = value as Partial<ShelfOrigin>;
  if (typeof id !== "string" || (area !== "catalog" && area !== "recent")) return;
  return {
    id, area, offset: coordinate(offset), horizontalOffset: coordinate(horizontalOffset),
    control: control === "actions" ? control : undefined,
  };
}

function readShelfOrder(value: unknown): ShelfBrowseOrder {
  if (value === "title-desc") return { field: "title", reversed: true };
  const saved = value && typeof value === "object" ? value as Partial<ShelfBrowseOrder> : null;
  const field = saved?.field === "lastRead" || saved?.field === "manual" ? saved.field : shelfSorts.find(([key]) => key === (saved?.field ?? value))?.[0] ?? "title";
  return { field, reversed: saved?.field === field && saved.reversed === true };
}

export function readShelfSession(): ShelfSession {
  const fallback = {
    query: "", range: "all", sort: { field: "manual", reversed: false }, layout: "grid", position: emptyShelfPosition(),
  } satisfies ShelfSession;
  try {
    const saved = JSON.parse(sessionStorage.getItem(shelfSessionKey) ?? "null") as
      (Partial<Omit<ShelfSession, "sort">> & { sort?: unknown }) | null;
    if (!saved) return fallback;
    // Old facet and favorite filters are intentionally ignored and never written back.
    // The old favorite sort never hid books: neither direction is the new favorite range.
    const oldFavoriteSort = saved.sort === "favorite"
      || (saved.sort as { field?: unknown } | null)?.field === "favorite";
    const position = saved.position;
    return {
      query: typeof saved.query === "string" ? saved.query : "",
      range: !oldFavoriteSort && typeof saved.scope !== "string" && saved.range === "favorites" ? "favorites" : "all",
      ...(typeof saved.scope === "string" && {
        scope: saved.scope,
        rootQuery: typeof saved.rootQuery === "string" ? saved.rootQuery : "",
        ...(typeof saved.rootScroll === "number" && { rootScroll: coordinate(saved.rootScroll) }),
        ...(typeof saved.rootOffset === "number" && { rootOffset: coordinate(saved.rootOffset) }),
      }),
      sort: readShelfOrder(saved.sort),
      layout: saved.layout === "list" ? "list" : "grid",
      position: {
        y: coordinate(position?.y),
        recentX: coordinate(position?.recentX),
        sortX: coordinate(position?.sortX),
        anchor: readOrigin(position?.anchor),
        focus: readOrigin(position?.focus),
      },
    };
  } catch {
    return fallback;
  }
}

export function writeShelfSession(session: ShelfSession) {
  try {
    sessionStorage.setItem(shelfSessionKey, JSON.stringify(session));
  } catch {
    // The live shelf is still usable when document storage is unavailable.
  }
}

import type { FluentIconName } from "./icons/catalog.ts";
import type { AppRoute } from "./types.ts";

export type Destination = Exclude<AppRoute, "reader">;

export const destinations = [
  { id: "library", label: "书架", icon: "library", activeIcon: "library-filled" },
  { id: "memory", label: "记忆", icon: "sparkle", activeIcon: "sparkle-filled" },
  { id: "settings", label: "设置", icon: "settings", activeIcon: "settings-filled" },
] as const satisfies readonly { id: Destination; label: string; icon: FluentIconName; activeIcon: FluentIconName }[];

export interface NavigationProps {
  activeTab: Destination;
  onSelect: (tab: Destination) => void;
  bookCount: number;
}

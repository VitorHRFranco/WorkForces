import type { ChatEntry, PrivateEntry } from "@workforces/protocol";
import { t } from "../i18n";
import { countUnread } from "./chat-format";

/** A aba do chat (#76): a geral do escritório, a da sala de reunião em que você está (#78) ou a privada com uma pessoa (o id dela). */
export type ChatTabId = "office" | "room" | number;

export interface ChatTab {
  id: ChatTabId;
  label: string;
  unread: number;
  /** A pessoa da conversa não está no escritório: a aba mostra o histórico, mas não envia. */
  offline: boolean;
}

/** O que as abas leem do escritório. */
export interface ChatTabsSource {
  office: readonly ChatEntry[];
  privates: ReadonlyMap<number, readonly PrivateEntry[]>;
  /** A conversa da sala em que você está (#78); null ou ausente fora de uma sala. */
  room?: readonly ChatEntry[] | null;
  nameOf(personId: number): string;
  isOnline(personId: number): boolean;
}

/** A outra pessoa de uma privada, vista por `meId`. */
export function conversationOf(entry: Pick<PrivateEntry, "fromId" | "toId">, meId: number): number {
  return entry.fromId === meId ? entry.toId : entry.fromId;
}

/**
 * A da sala primeiro (só dentro de uma), depois a geral, depois as conversas abertas na ordem dada. `seen`: a última
 * mensagem vista de cada aba.
 */
export function chatTabs(source: ChatTabsSource, open: readonly number[], seen: ReadonlyMap<ChatTabId, number | null>): ChatTab[] {
  const tabs: ChatTab[] = [];
  if (source.room) tabs.push({ id: "room", label: t("chat.roomTab"), unread: countUnread(source.room, seen.get("room") ?? null), offline: false });
  tabs.push({ id: "office", label: t("chat.officeTab"), unread: countUnread(source.office, seen.get("office") ?? null), offline: false });
  for (const id of open) {
    tabs.push({ id, label: source.nameOf(id), unread: countUnread(source.privates.get(id) ?? [], seen.get(id) ?? null), offline: !source.isOnline(id) });
  }
  return tabs;
}

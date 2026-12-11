import { ROOM_HISTORY, type ChatEntry } from "@workforces/protocol";

/** Histórico em memória do chat de cada sala (#78): apagado quando a sala esvazia. */
export class RoomLog {
  private readonly byRoom = new Map<string, ChatEntry[]>();

  add(room: string, entry: ChatEntry): void {
    let entries = this.byRoom.get(room);
    if (!entries) {
      entries = [];
      this.byRoom.set(room, entries);
    }
    entries.push(entry);
    if (entries.length > ROOM_HISTORY) entries.shift();
  }

  history(room: string): ChatEntry[] {
    return [...(this.byRoom.get(room) ?? [])];
  }

  clear(room: string): void {
    this.byRoom.delete(room);
  }
}

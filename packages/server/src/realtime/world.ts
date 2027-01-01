import { LIMITS, type Appearance, type DeskStates, type DeskStyle, type RobotStyle, deskRefuses, hearingGain, inMusic, inZone, roomAt, roomRefuses, canShareAt, screenPlaceAt, type ScreenPlace, type ChatEntry, type DeskInfo, type Direction, type Focus, type OfficeMap, type PlayerInfo, type PlayerRole, type PlayerStatus, type Point, type VoiceState } from "@workforces/protocol";

export interface Person {
  readonly id: number;
  readonly name: string;
}

/** O escritório em memória: dono de cada mesa (espelho do banco) e quem está online (com a posição) e as últimas mensagens do chat. */
export class World {
  private readonly ownerByDesk = new Map<string, Person>();
  private readonly deskByOwner = new Map<number, string>();
  private readonly players = new Map<number, PlayerInfo>();
  /** Status de sessão de quem não está "available" (#60). */
  private readonly statuses = new Map<number, PlayerStatus>();
  /** Quem está em foco (#177), e até quando. */
  private readonly focuses = new Map<number, Focus>();
  /** O recado de quem está online (#77): só em memória, some quando a pessoa sai. */
  private readonly notes = new Map<number, string>();
  /** O headset e o microfone de quem está online (#89); quem não mandou nada (app antigo) não tem voz. */
  private readonly voices = new Map<number, VoiceState>();
  /** Quem está compartilhando a tela (#118). */
  private readonly sharing = new Set<number>();
  /** Onde cada um estava ao sair (só enquanto o servidor estiver no ar). */
  private readonly lastSeen = new Map<number, PlayerInfo>();
  private readonly chatLog: ChatEntry[] = [];
  /** Nomes trocados com o servidor no ar (`PUT /api/me/name`): valem sobre o `Person` que um socket guardou ao conectar. */
  private readonly renamed = new Map<number, string>();
  private nextChatId = 1;
  /** Quem fechou a mesa (espelho do banco). */
  private readonly closed: Set<number>;
  /** O estilo da mesa de cada pessoa (#63, espelho do banco): segue a pessoa para a mesa que ela ocupar. */
  private readonly styles: Map<number, DeskStyle>;
  /** O estilo do robô de cada pessoa (#75, espelho do banco): segue a pessoa para a mesa que ela ocupar. */
  private readonly robotStyles: Map<number, RobotStyle>;
  /** O dono e a porta de cada mesa, para as regras da bolha (#109). */
  private readonly deskStates: DeskStates = {
    get: (deskId) => {
      const owner = this.ownerByDesk.get(deskId);
      return { ownerId: owner?.id ?? null, closed: owner !== undefined && this.closed.has(owner.id) };
    },
  };

  /** A sala está fechada para esta pessoa (#122)? Quem sabe das reuniões responde. */
  roomShut: (userId: number, room: string) => boolean = () => false;
  /** Uma mesa mudou de dono: quem depende do lugar das pessoas (#118) confere de novo. */
  deskChanged: () => void = () => {};
  /** Alguém entrou ou saiu: quantas pessoas estão no escritório agora (#176). */
  onlineChanged: (people: number) => void = () => {};

  constructor(
    readonly map: OfficeMap,
    owners: ReadonlyMap<string, Person>,
    closed: ReadonlySet<number> = new Set(),
    styles: ReadonlyMap<number, DeskStyle> = new Map(),
    robotStyles: ReadonlyMap<number, RobotStyle> = new Map(),
  ) {
    this.closed = new Set(closed);
    this.styles = new Map(styles);
    this.robotStyles = new Map(robotStyles);
    for (const [deskId, owner] of owners) {
      if (map.desks.some((desk) => desk.id === deskId)) this.setDesk(owner, deskId);
    }
  }

  isClosed(userId: number): boolean {
    return this.closed.has(userId);
  }

  /** Abre ou fecha a mesa da pessoa; devolve a mesa dela, se mudou (para avisar os navegadores). */
  setClosed(person: Person, closed: boolean): DeskInfo[] {
    if (this.closed.has(person.id) === closed) return [];
    if (closed) this.closed.add(person.id);
    else this.closed.delete(person.id);
    const deskId = this.deskIdOf(person.id);
    return deskId === null ? [] : [this.deskInfo(deskId)];
  }

  /** Troca o estilo da mesa da pessoa; devolve a mesa dela, se tiver (para avisar os navegadores). */
  setDeskStyle(userId: number, style: DeskStyle): DeskInfo[] {
    this.styles.set(userId, style);
    const deskId = this.deskIdOf(userId);
    return deskId === null ? [] : [this.deskInfo(deskId)];
  }

  /** Troca o estilo do robô da pessoa (#75); devolve a mesa dela, se tiver (para avisar os navegadores). */
  setRobotStyle(userId: number, style: RobotStyle): DeskInfo[] {
    this.robotStyles.set(userId, style);
    const deskId = this.deskIdOf(userId);
    return deskId === null ? [] : [this.deskInfo(deskId)];
  }

  /** Próximo id de chat, compartilhado com as salas (#78) para o cliente não confundir ids. */
  allocateChatId(): number {
    return this.nextChatId++;
  }

  /** Guarda a mensagem (nunca vai para o disco nem para o log). */
  addChat(from: Person, text: string, at: number): ChatEntry {
    const entry: ChatEntry = { id: this.nextChatId++, fromId: from.id, name: this.nameOf(from), text, at };
    this.chatLog.push(entry);
    if (this.chatLog.length > LIMITS.chatHistory) this.chatLog.shift();
    return entry;
  }

  chat(): ChatEntry[] {
    return [...this.chatLog];
  }

  deskIdOf(userId: number): string | null {
    return this.deskByOwner.get(userId) ?? null;
  }

  /** Registra a mesa da pessoa; devolve as mesas que mudaram (para avisar os navegadores). */
  setDesk(person: Person, deskId: string | null): DeskInfo[] {
    const previous = this.deskIdOf(person.id);
    if (previous === deskId) return [];
    const changed: DeskInfo[] = [];
    if (previous !== null) {
      this.ownerByDesk.delete(previous);
      this.deskByOwner.delete(person.id);
      changed.push(this.deskInfo(previous));
    }
    if (deskId !== null) {
      const former = this.ownerByDesk.get(deskId);
      if (former && former.id !== person.id) this.deskByOwner.delete(former.id);
      this.ownerByDesk.set(deskId, person);
      this.deskByOwner.set(person.id, deskId);
      changed.push(this.deskInfo(deskId));
    }
    this.deskChanged();
    return changed;
  }

  /** Todas as mesas do mapa, na ordem do mapa. */
  desks(): DeskInfo[] {
    return this.map.desks.map((desk) => this.deskInfo(desk.id));
  }

  isOnline(userId: number): boolean {
    return this.players.has(userId);
  }

  /**
   * Entra no mapa: na última posição conhecida ou na entrada. Quem já está online continua onde está. Quem estava na mesa
   * fechada de outra pessoa, ou sem convite numa sala fechada (#122), saiu dela ao cair: volta na entrada (#109).
   */
  join(person: Person, appearance: Appearance | null, role: PlayerRole | null = null): PlayerInfo {
    const current = this.players.get(person.id);
    if (current) return this.withStatus(current);
    const seen = this.lastSeen.get(person.id);
    const last = seen && !this.refuses(person.id, null, seen) ? seen : undefined;
    // A aparência do join vale sempre (a gravada no banco é a verdade), inclusive para quem volta pelo lastSeen.
    const { role: _lastRole, ...base }: PlayerInfo = last
      ? { ...last, name: this.nameOf(person), moving: false, appearance }
      : { id: person.id, name: this.nameOf(person), x: this.map.spawn.x, y: this.map.spawn.y, dir: "down", moving: false, appearance };
    // O papel também vem de agora (#71): quem foi promovido ou rebaixado enquanto estava fora volta com o novo.
    const player: PlayerInfo = role ? { ...base, role } : base;
    this.players.set(person.id, player);
    this.onlineChanged(this.players.size);
    return player;
  }

  /** Troca o papel de quem está online (#71); devolve false se a pessoa não está no mapa (o próximo `join` já traz o novo). */
  setRole(userId: number, role: PlayerRole | null): boolean {
    const player = this.players.get(userId);
    if (!player) return false;
    const { role: _old, ...base } = player;
    this.players.set(userId, role ? { ...base, role } : base);
    return true;
  }

  nameOf(person: Person): string {
    return this.renamed.get(person.id) ?? person.name;
  }

  /** A pessoa trocou de nome: o jogador (online ou o último visto), a mesa e o chat que vier depois usam o novo. */
  renamePlayer(userId: number, name: string): void {
    this.renamed.set(userId, name);
    const player = this.players.get(userId);
    if (player) this.players.set(userId, { ...player, name });
    const last = this.lastSeen.get(userId);
    if (last) this.lastSeen.set(userId, { ...last, name });
    const deskId = this.deskIdOf(userId);
    if (deskId !== null) this.ownerByDesk.set(deskId, { id: userId, name });
  }

  /** Troca a aparência de quem está online; null se a pessoa não está (o próximo `join` já traz a nova). */
  setAppearance(userId: number, appearance: Appearance): PlayerInfo | null {
    const player = this.players.get(userId);
    if (!player) return null;
    const changed: PlayerInfo = { ...player, appearance };
    this.players.set(userId, changed);
    return changed;
  }

  /** Escreve ou apaga (null) o recado de quem está online (#77); devolve true só quando muda. */
  setStatusNote(userId: number, note: string | null): boolean {
    if (!this.players.has(userId)) return false;
    if ((this.notes.get(userId) ?? null) === note) return false;
    if (note === null) this.notes.delete(userId);
    else this.notes.set(userId, note);
    return true;
  }

  /** O recado que os outros veem (#105): só com a pessoa Ausente ou Ocupada. Em Disponível, ele fica guardado. */
  visibleNote(userId: number): string | null {
    return this.statuses.has(userId) ? (this.notes.get(userId) ?? null) : null;
  }

  /** O status de quem está online (#60); quem não mandou nenhum está Disponível. */
  statusOf(userId: number): PlayerStatus {
    return this.statuses.get(userId) ?? "available";
  }

  /** Em foco (#177): até quando, ou null se a pessoa não está. */
  focusOf(userId: number): Focus | null {
    return this.focuses.get(userId) ?? null;
  }

  /** Troca o status de sessão de quem está online (#60); devolve true só quando muda. O foco (#177) só existe em Ocupado. */
  setStatus(userId: number, status: PlayerStatus, asked: Focus | null = null): boolean {
    if (!this.players.has(userId)) return false;
    const focus = status === "busy" ? asked : null;
    const before = this.focusOf(userId);
    if (this.statusOf(userId) === status && (before === null) === (focus === null) && before?.until === focus?.until) return false;
    if (focus) this.focuses.set(userId, focus);
    else this.focuses.delete(userId);
    if (status === "available") this.statuses.delete(userId);
    else this.statuses.set(userId, status);
    return true;
  }

  /** Troca o headset e o microfone de quem está online (#89); devolve true só quando muda. */
  setVoice(userId: number, state: VoiceState): boolean {
    if (!this.players.has(userId)) return false;
    const current = this.voices.get(userId);
    if (current && current.hearing === state.hearing && current.mic === state.mic) return false;
    this.voices.set(userId, { hearing: state.hearing, mic: state.mic });
    return true;
  }

  voiceOf(userId: number): VoiceState | null {
    return this.voices.get(userId) ?? null;
  }

  /** Começou ou parou de compartilhar a tela (#118). */
  setSharing(userId: number, active: boolean): void {
    if (active) this.sharing.add(userId);
    else this.sharing.delete(userId);
  }

  /** A voz de um alcança o outro (#89): as paredes da sala isolam, e a mesa com dono contém a voz (#109). */
  canHear(speakerId: number, listenerId: number): boolean {
    const from = this.position(speakerId);
    const to = this.position(listenerId);
    if (speakerId === listenerId || !from || !to) return false;
    return hearingGain(this.map, this.deskStates, from, to) > 0;
  }

  leave(userId: number): void {
    const player = this.players.get(userId);
    if (!player) return;
    this.lastSeen.set(userId, { ...player, moving: false });
    this.players.delete(userId);
    this.statuses.delete(userId);
    this.focuses.delete(userId);
    this.notes.delete(userId);
    this.voices.delete(userId);
    this.sharing.delete(userId);
    this.onlineChanged(this.players.size);
  }

  /**
   * Nova posição, limitada aos limites do mapa (colisão com paredes é conferida só no navegador). `refused`: o passo entrava
   * na mesa fechada de outra pessoa (#109) ou numa sala fechada (#122), e ela continua onde estava, parada.
   */
  move(userId: number, x: number, y: number, dir: Direction, moving: boolean): { player: PlayerInfo; refused: boolean } | null {
    const player = this.players.get(userId);
    if (!player) return null;
    const to = { x: clamp(x, 0, this.map.widthPx), y: clamp(y, 0, this.map.heightPx) };
    const refused = this.refuses(userId, player, to);
    const moved: PlayerInfo = refused ? { ...player, dir, moving: false } : { ...player, ...to, dir, moving };
    this.players.set(userId, moved);
    return { player: moved, refused };
  }

  private refuses(userId: number, from: Point | null, to: Point): boolean {
    return deskRefuses(this.map, this.deskStates, userId, from, to) || roomRefuses(this.map, (room) => this.roomShut(userId, room), from, to);
  }

  /** Quem está online. O recado guardado de `viewerId` vem sempre para ele; o dos outros, só o visível (#105). */
  online(viewerId?: number): PlayerInfo[] {
    return [...this.players.values()].map((player) => this.withStatus(player, viewerId));
  }

  /** O jogador com o status, o recado, a voz e a tela de agora (#60, #77, #89, #118). */
  private withStatus(player: PlayerInfo, viewerId?: number): PlayerInfo {
    const status = this.statuses.get(player.id);
    const focus = this.focuses.get(player.id);
    const statusNote = (player.id === viewerId ? this.notes.get(player.id) : this.visibleNote(player.id)) ?? undefined;
    const voice = this.voices.get(player.id);
    return { ...player, ...(status ? { status } : {}), ...(focus ? { focus } : {}), ...(statusNote !== undefined ? { statusNote } : {}), ...(voice ? { voice } : {}), ...(this.sharing.has(player.id) ? { sharing: true } : {}) };
  }

  position(userId: number): Point | null {
    const player = this.players.get(userId);
    return player ? { x: player.x, y: player.y } : null;
  }

  /** A sala onde a pessoa está agora pela posição do servidor (#78); null se fora ou offline. */
  roomOf(userId: number): string | null {
    const pos = this.position(userId);
    return pos ? roomAt(this.map, pos) : null;
  }

  /** A pessoa está onde a música do lounge toca (#125)? Conta a folga de quem está saindo. */
  hearsMusic(userId: number): boolean {
    const pos = this.position(userId);
    return pos !== null && inMusic(this.map, pos, true);
  }

  /** Onde uma tela compartilhada alcança a pessoa (#118); null se ela não está na sala nem numa mesa com dono. */
  screenPlaceOf(userId: number): ScreenPlace | null {
    const pos = this.position(userId);
    return pos ? screenPlaceAt(this.map, this.deskStates, pos) : null;
  }

  canShareScreen(userId: number, place: ScreenPlace): boolean {
    return canShareAt(place, this.deskStates, userId);
  }

  /** Ids de quem está online e dentro desta sala (#78). */
  inRoom(room: string): number[] {
    const ids: number[] = [];
    for (const player of this.players.values()) {
      if (roomAt(this.map, player) === room) ids.push(player.id);
    }
    return ids;
  }

  private deskInfo(deskId: string): DeskInfo {
    const owner = this.ownerByDesk.get(deskId);
    const info: DeskInfo = { id: deskId, ownerId: owner?.id ?? null, ownerName: owner ? this.nameOf(owner) : null, closed: owner ? this.closed.has(owner.id) : false };
    const style = owner ? this.styles.get(owner.id) : undefined;
    const robotStyle = owner ? this.robotStyles.get(owner.id) : undefined;
    return { ...info, ...(style ? { style } : {}), ...(robotStyle ? { robotStyle } : {}) };
  }

  /** Quem assiste precisa estar na zona da mesa do dono, com folga de 1 tile; dono sem mesa no mapa não pode ser assistido. */
  canWatch(viewerId: number, ownerId: number): boolean {
    const deskId = this.deskIdOf(ownerId);
    const desk = deskId === null ? undefined : this.map.desks.find((candidate) => candidate.id === deskId);
    const viewer = this.position(viewerId);
    return desk !== undefined && viewer !== null && inZone(desk.zone, viewer, this.map.tileSize);
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

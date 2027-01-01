import { AiId, DOOR_FOOT, FEATURE_BOARD, FEATURE_CLAIM_DESK, FEATURE_DESK_BUBBLE, FEATURE_KNOCK, FEATURE_MEETING, FEATURE_MUSIC, FEATURE_STATS, FEATURE_STATUS, PARTS, REACTIONS, ROBOT_ACCESSORIES, ROBOT_COLORS, atDoorOf, boardSpot, deskAt, deskRefuses, inMusic, isLoose, isStatsPiece, musicPieceOf, parseDeskStyle, pieceFoot, pieceImage, propDef, propOrigin, roomAt, roomRefuses, withDecor, type AgentInfo, type Appearance, type DecorPiece, type DecorState, type Direction, type Focus, type MapBoard, type MapDoor, type MapProp, type OfficeMap, type PlayerInfo, type PlayerStatus, type Point, type Rect, type PrCi, type PullRequest, type Reaction, type Seat, type WalkGrid } from "@workforces/protocol";
import Phaser from "phaser";
import type { Draft } from "../decor/draft";
import type { OfficeState } from "../office/office-state";
import { aiOf } from "../office/panel-state";
import { AI_LOGOS } from "../theme/ai-logos";
import { slide } from "./collide";
import { blockedZones, keepOut, shutRooms } from "./closed-desks";
import { shownAreas, type DeskArea } from "./desk-area";
import { besideHand, isPoking, nudgeCursor } from "./nudge-cursor";
import { nudgeTarget, type MapPerson } from "./person-click";
import { HOVER_BODY, hoverTarget } from "../office/hover-tip";
import { deskNotes } from "./desk-note";
import { FOCUS_SIGN_COLOR, FocusTag, focusAtDesks, signParts } from "./focus-tag";
import { BubbleView, REACTION_TEXTURE_PREFIX } from "./bubble-view";
import { cameraCorner, panelInset } from "./camera";
import { BubbleBoard } from "./chat-bubble";
import { layoutDesks, liftClear, plateStack, robotAccessoryKey, robotLook, robotTextureKey, type Box } from "./desk-layout";
import { highlightedDesk } from "./desk-click";
import { chooseView, deskPropOf, deskSprites } from "./desk-style-view";
import { ARROW_ROWS, Floor, HELD_FITS, HELD_REFUSED, HELD_TINT, SPRITE_DEPTH, arrowBob, arrowTip, onArrow, pieceDepth, resettle } from "./decor-view";
import type { MoveState } from "./move-sender";
import { composeSheet, sheetDigest, sheetTop, type Rgba } from "./compose";
import { FOOT_Y, PERSON_FRAME, animKey, appearanceOf, nameAboveFeet, poseFrames, poseOf, type PoseKind } from "./people";
import { PERSON_TEXTURE_PREFIX, PeopleTextures } from "./people-textures";
import { boardAt } from "./board-spot";
import { DOOR_FRAME, DOOR_TOP, doorCapFrame, doorImage, doorSignAt, doorViews, knockDoorAt, knockSpots, nextCapAlpha, nextDoorStep, type DoorView, type DoorWay } from "./doors";
import { LiveBadge } from "./live-badge";
import { prBadge } from "./pr-badge";
import { reactionForKey } from "./reaction-keys";
import { stopsWalk, UntilReady, walkTick, type AutoWalk } from "./route";
import { SIT_DELAY_MS, nearestSeat, seatAt, standSpot } from "./seating";
import { statusAlpha, statusColor } from "./status-dot";
import { ICON_PATHS, type VoiceMark } from "./voice-mark";
import { Track, WALK_SPEED } from "./track";
import { deskTarget, findPath, musicSpots, personTarget } from "./walk-grid";
import { WALL_HINT_MS, hintInView, hintRects, wallHint } from "./wall-hint";
import { meetingTvs, tvAt, tvFrame, tvSpots, type MeetingTv } from "./meeting-tv";
import { DRAG_PX, NORMAL_ZOOM, glide, keyZoom, labelScale, wheelZoom, zoomKey } from "./zoom";
import { prTip } from "../office/pr";
import { focusTag } from "../office/focus";
import { lang, onLangChange, t } from "../i18n";

const TILES_KEY = "tiles";
/** As peças do personagem são carregadas como "part:<arquivo>" (sprites/parts/<arquivo>). */
const PART_PREFIX = "part:";
const PROPS_KEY = "props";
const DOORS_KEY = "doors";
const MAP_KEY = "office";
/** O selo da IA ao lado do robô (#9): o logo num círculo, em pixels do mapa. */
const AI_BADGE_SIZE = 10;
/** A textura tem mais pixels que o selo, para o logo ficar nítido com o zoom da câmera. */
const AI_BADGE_PX = 64;
/** A marca da voz à direita do nome (#89), em pixels do mapa; a textura tem a folga do selo. */
const VOICE_MARK_SIZE = 9;
const voiceMarkKey = (mark: VoiceMark): string => `voice-${mark}`;
const aiBadgeKey = (ai: AiId): string => `ai-badge-${ai}`;
const robotWorkingAnim = (textureKey: string): string => `${textureKey}-working`;
/** Imagens de packages/client/public/sprites (geradas por tools/art/build_art.py). */
const SPRITES_URL = "/sprites";
const ROBOT_SIZE = { width: 24, height: 28 };
/** O nome do agente em cima do robô, com o contorno. */
const LABEL_HEIGHT = 9;
/** A distância da dica da cota (#92) ao robô: o nome dele fica à vista. */
const ROBOT_TIP_GAP = 11;
/** O brilho em volta da TV e do quadro da sala (#150): um contorno por pixel, cada vez mais fraco para fora. */
const WALL_GLOW_COLOR = 0x5fb4e6;
const WALL_GLOW = [0.9, 0.7, 0.5, 0.32, 0.16];
/** Pixels por segundo: a mesma com que o boneco dos outros segue o caminho (#58). */
const SPEED = WALK_SPEED;
const SMALL_TEXT_DEPTH = 9_000;
const LABEL_DEPTH = 10_000;
/** As bolhas do chat ficam acima de tudo do mapa, nomes incluídos (#57). */
const BUBBLE_DEPTH = LABEL_DEPTH + 1;
const DIRECTIONS: Direction[] = ["up", "down", "left", "right"];
/** Todos os arquivos de sprites/parts/: as peças de todos os corpos e as camadas de trás. */
const PART_FILES: string[] = Object.values(PARTS).flatMap((entry) => {
  const part: { file?: string; byBody?: Record<string, string>; behind?: string } = entry;
  return [part.file, ...Object.values(part.byBody ?? {}), part.behind].filter((file): file is string => file !== undefined);
});
const POSES: PoseKind[] = ["walk", "idle", "sit"];
/** Contorno escuro: os textos continuam legíveis sobre o piso e os móveis. */
const OUTLINE = { stroke: "#1d2027", strokeThickness: 2 };
const CLOSED_SIGN_COLOR = 0x9c3b3b;
const CLOSED_SIGN_BORDER = 0x1d2027;
/** A área da mesa de alguém no chão (#109): verde aberta, vermelha fechada. */
const AREA_OPEN = 0x7fd98a;
const AREA_CLOSED = 0xe05a5a;
/** O post-it do recado na mesa (#105). */
const NOTE_PAPER = 0xf4b41b;
const NOTE_INK = "#1d2027";
const NOTE_TEXT_WIDTH = 92;
/** A folga embaixo das letras do nome na mesa. */
const PLATE_FOOT = 2;

/** Até onde andar sozinho: uma pessoa (#62), uma sala (#122), uma porta fechada, para bater nela (#123), um quadro na parede (#119), a TV de uma sala (#150), o aparelho de som (#125), ou a própria mesa (#177). */
export type WalkRequest = { personId: number } | { room: string } | { knockOn: string } | { board: string } | { tv: string } | { music: true } | { myDesk: true };

/** O amarelo e o escuro do tema, na seta em cima do aparelho de som. */
const ARROW_COLOR = 0xffe24a;
const ARROW_EDGE = 0x23272a;
/** Os quadros da animação do aparelho de som (#125), e quantos por segundo. */
const MUSIC_FRAMES = 4;
const MUSIC_FPS = 5;

export interface OfficeSceneDeps {
  state: OfficeState;
  map: OfficeMap;
  /** O .tmj já baixado pela página (o mesmo que o servidor usa). */
  tiledJson: unknown;
  tilesUrl: string;
  onMove(state: MoveState): void;
  /** Mesa em cuja zona o avatar está (null fora de todas). */
  onZone(deskId: string | null): void;
  /** Sala com chat próprio em que o avatar está (#78); null fora de todas. */
  onRoom(roomId: string | null): void;
  /** Tentou entrar numa sala fechada sem convite (#122): uma vez por tentativa. */
  onShutRoom(roomId: string): void;
  /** A sala em cuja porta fechada você está (#123); null longe de todas. */
  onKnockable(roomId: string | null): void;
  /** Clique numa porta em que dá para bater (#123). */
  onDoorClick(doorId: string): void;
  /** Chegou à porta clicada: bater nela. */
  onKnock(roomId: string): void;
  /** Clique num quadro na parede (#119) de uma sala em que a pessoa pode entrar. */
  onBoardClick(boardId: string): void;
  /** Está na sala do quadro clicado: abri-lo. */
  onBoard(roomId: string): void;
  /** Clique na TV (#150) de uma sala em que a pessoa pode entrar. */
  onTvClick(roomId: string): void;
  /** Está na sala da TV clicada: mostrar a reunião dela. */
  onTv(roomId: string): void;
  /** Clique no aparelho de som do lounge (#125). */
  onMusicClick(): void;
  /** Está no lounge, depois do clique no aparelho: mostrar a música. */
  onMusic(): void;
  /** Clique num painel de números (#176), de qualquer lugar do mapa: `at` é o ponto da peça. */
  onStatsClick(at: Point): void;
  /** Clique no mapa, em coordenadas do mapa (a página decide se foi na própria mesa). Não move o avatar. */
  onDeskClick(point: Point): void;
  /** Clique em alguém que dá para cutucar (#110). Vale no lugar do clique na mesa. */
  onPersonClick(playerId: number): void;
  /** Reação rápida pelas teclas 1 a 5 no mapa (#59). */
  onReact(reaction: Reaction): void;
  /** O que mostrar da voz ao lado do nome da pessoa (#89); null sem nada. */
  voiceMark(playerId: number): VoiceMark | null;
  /** Clique na plaquinha do PR em cima de um robô (#120). */
  onPrClick(pr: PullRequest): void;
  /** A cota da IA deste agente, para a dica do robô (#92); null quando não é um agente seu neste computador. */
  quotaTip(agent: AgentInfo): string | null;
  /** O zoom com que o mapa abre (#138). */
  zoom(): number;
  /** O zoom mudou (aqui já vem o de chegada, antes do deslize), ou a câmera se soltou do boneco ou voltou para ele. */
  onView(zoom: number): void;
}

/** Um retângulo em coordenadas da página. */
export type PageRect = { x0: number; y0: number; x1: number; y1: number };

interface Remote {
  sprite: Phaser.GameObjects.Sprite;
  name: Phaser.GameObjects.Text;
  /** Bolinha de status à esquerda do nome (#60). */
  statusDot: Phaser.GameObjects.Arc;
  /** Falando, microfone mutado ou sem ouvir, à direita do nome (#89). */
  voiceMark: Phaser.GameObjects.Image;
  /** Compartilhando a tela, depois do nome e da voz (#118). */
  liveBadge: LiveBadge;
  /** "em foco até 15h10", em cima do nome, com a pessoa fora da própria mesa (#177). */
  focusTag: FocusTag;
  /** A bolha do chat em cima dele (#57). */
  bubble: BubbleView;
  track: Track;
  /** A folha da aparência dele (PeopleTextures). */
  textureKey: string;
  /** A `appearance` do jogador de onde a folha saiu: só se confere de novo quando ela muda. */
  appearanceSource: unknown;
}

/** Leituras da cena para os testes E2E. */
export interface WorkforcesHook {
  /** O zoom na tela, o ponto do mapa no meio dela, e se a câmera segue o seu avatar (#138). */
  view(): Point & { zoom: number; following: boolean };
  /** A posição do seu avatar. */
  position(): Point;
  /** O `appearanceKey` da aparência que a cena mostra para a pessoa com esse nome (você ou outro); null se ela não está na cena. */
  appearanceKeyOf(name: string): string | null;
  /** Onde a cena desenha o boneco da pessoa com esse nome (você ou outro), já interpolado; null se ela não está na cena. */
  positionOf(name: string): Point | null;
  /** O id da sua mesa (null sem mesa). */
  myDeskId(): string | null;
  /** Ainda escolhendo a mesa ao entrar (#68). */
  choosing(): boolean;
  /** As mesas sem dono, na ordem do mapa (#68). */
  freeDeskIds(): string[];
  /** O centro da zona da mesa em coordenadas da página (clientX/clientY), com a câmera de agora; null se a mesa não existe. */
  deskScreenPoint(deskId: string): Point | null;
  /** A zona da mesa em coordenadas da página (cantos de cima à esquerda e de baixo à direita); null se a mesa não existe. */
  deskScreenZone(deskId: string): { x0: number; y0: number; x1: number; y1: number } | null;
  /** O ponto da página (clientX/clientY) no meio do corpo da pessoa com esse nome (#77); null se ela não está na cena. */
  personScreenPoint(name: string): Point | null;
  /** O meio do primeiro robô da pessoa com esse nome, em coordenadas da página (#92); null sem robô. */
  robotScreenPoint(ownerName: string): Point | null;
  /** Os agentes cujo robô mostra o "!" agora (#72). */
  robotAlerts(): string[];
  /** As texturas desenhadas para os robôs da pessoa com esse nome (#75). */
  robotsOf(name: string): { texture: string; accessory: string | null }[];
  /** A IA do selo de cada robô da pessoa com esse nome (#9). */
  robotAisOf(name: string): AiId[];
  /** Os robôs da pessoa com esse nome: o nome do agente e o meio do desenho em coordenadas da página (#83). */
  robotPointsOf(name: string): { label: string; x: number; y: number }[];
  /** As plaquinhas de PR dos robôs da pessoa com esse nome (#120), com o meio de cada uma em coordenadas da página. */
  prBadgesOf(name: string): { label: string; number: number; ci: PrCi | null; x: number; y: number }[];
  /** A marca da voz ao lado do nome da pessoa (#89); null sem marca. */
  voiceMarkOf(name: string): string | null;
  /** O selo de quem compartilha a tela, ao lado do nome da pessoa (#118); null sem selo. */
  liveBadgeOf(name: string): string | null;
  /** O recado no post-it da mesa da pessoa com esse nome (#105); null sem post-it. */
  deskNoteOf(ownerName: string): string | null;
  /** A plaquinha de foco da pessoa com esse nome (#177): o texto, e se ela está na mesa ou em cima do nome; null sem ela. */
  focusTagOf(name: string): { text: string; on: "desk" | "name" } | null;
  /** As áreas de mesa demarcadas no chão agora (#109). */
  deskAreas(): { deskId: string; closed: boolean }[];
  doors(): DoorView[];
  /** O meio das folhas da porta em coordenadas da página (#123); null se ela não existe. */
  doorScreenPoint(doorId: string): Point | null;
  /** O meio do quadro branco na parede em coordenadas da página (#119); null se ele não existe. */
  boardScreenPoint(boardId: string): Point | null;
  /** A TV de cada sala (#150): o que ela mostra ("tv": apagada) e o meio dela em coordenadas da página. */
  tvs(): { room: string; shows: string; x: number; y: number }[];
  /** Quantas coisas da parede da sala piscam agora para quem acabou de entrar (#150). */
  wallHints(): number;
  /** As peças da decoração no mapa agora (#127), sem a que está na mão. */
  pieces(): { sprite: string; x: number; y: number }[];
  /** Um ponto do mapa em coordenadas da página. */
  mapScreenPoint(x: number, y: number): Point;
  /** O texto da dica ao passar o mouse agora: a cota do robô (#92); null sem dica. */
  hoverTip(): string | null;
  /** O retângulo dela em coordenadas da página. */
  hoverTipRect(): PageRect | null;
  /** O texto da bolha de mensagem sobre a pessoa com esse nome agora (#76); null sem bolha de mensagem. */
  bubbleOf(name: string): string | null;
  /** O resumo da folha que a página monta para a aparência, com as peças lidas pelo navegador (#21). */
  sheetDigest(appearance: Appearance): string;
}
type WindowWithHook = Window & { __workforces?: WorkforcesHook };

type ArrowKeys = Record<"up" | "down" | "left" | "right", Phaser.Input.Keyboard.Key>;
type WasdKeys = Record<"W" | "A" | "S" | "D", Phaser.Input.Keyboard.Key>;

export class OfficeScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Sprite;
  /** O mapa com a decoração de agora (#127): os móveis e os assentos mudam sem recarregar a página. */
  private map: OfficeMap;
  /** O que barra a passagem nele, e onde dá para andar. */
  private floor!: Floor;
  private decorShown: DecorState | null = null;
  /** A imagem de cada peça da decoração. */
  private readonly pieceImages = new Map<MapProp, Phaser.GameObjects.Image>();
  /** O rascunho de quem está decorando (#127): no lugar das peças de todos, a cena desenha as dele. */
  private draft: Draft | null = null;
  private offDraft: (() => void) | null = null;
  private heldImage: Phaser.GameObjects.Image | null = null;
  /** O chão que a peça na mão ocupa: verde onde ela cabe, vermelho onde não. */
  private heldMark!: Phaser.GameObjects.Graphics;
  /** A seta que mostra que dá para trocar o aparelho de som (#125). */
  private swapArrow!: Phaser.GameObjects.Graphics;
  private swapArrowKey = "";
  /** Quanto da tela, embaixo, a bandeja de peças cobre. */
  private trayHeight = 0;
  private nameTag!: Phaser.GameObjects.Text;
  private myStatusDot!: Phaser.GameObjects.Arc;
  private myVoiceMark!: Phaser.GameObjects.Image;
  private myLiveBadge!: LiveBadge;
  private myFocusTag!: FocusTag;
  private cursors!: ArrowKeys;
  private wasd!: WasdKeys;
  /** A folha da sua aparência. */
  private textureKey = "";
  /** A `appearance` do seu jogador de onde a sua folha saiu (undefined antes de ele aparecer no estado). */
  private appearanceSource: unknown = undefined;
  /** As folhas das aparências em cena, montadas uma vez cada. */
  private people!: PeopleTextures<Rgba>;
  /** A altura do nome acima dos pés de quem usa cada folha: um chapéu alto o leva para cima (#129). */
  private readonly nameHeights = new Map<string, number>();
  /** Os pixels de cada peça carregada, lidos uma vez. */
  private readonly partPixels = new Map<string, Rgba>();
  /** As imagens das peças, guardadas fora do Phaser: elas só são lidas para montar as folhas, nunca desenhadas (#21). */
  private readonly partImages = new Map<string, HTMLImageElement>();
  private readonly remotes = new Map<number, Remote>();
  /** O que a bolha de cada pessoa mostra: a mensagem do chat ou os pontinhos (#57). */
  private readonly bubbles = new BubbleBoard();
  private myBubble!: BubbleView;
  /** A dica com o recado ao passar o mouse no personagem (#77). */
  private tip!: Phaser.GameObjects.Text;
  /** As letras ao lado da mão que cutuca (#152). */
  private nudgeTip!: Phaser.GameObjects.Text;
  /** Os recados desenhados nas mesas agora (#105). */
  private shownNotes: ReadonlyMap<string, string> = new Map();
  /** As mesas com a plaquinha de foco no lugar de "fechada" (#177). */
  private deskFocus: ReadonlyMap<string, Focus> = new Map();
  private dir: Direction = "down";
  private zone: string | null = null;
  private room: string | null = null;
  /** As portas do mapa (#121): a imagem, em que passo cada uma está e a placa de sala fechada (#122). */
  private doors: { image: Phaser.GameObjects.Image; cap: Phaser.GameObjects.Image; step: number; way: DoorWay; sign: { lang: string; board: Phaser.GameObjects.Container } | null }[] = [];
  /** A sala fechada em que você está batendo agora (#122), para avisar uma vez só. */
  private bumped: string | null = null;
  private doorsShown: DoorView[] = [];
  private keyboardWanted = true;
  private panelOpen = false;
  /** O zoom de agora, e aquele até onde a roda está deslizando (#138). */
  private zoom = NORMAL_ZOOM;
  private targetZoom = NORMAL_ZOOM;
  /** O ponto do mapa em que a pessoa deixou a câmera; null seguindo o avatar. */
  private away: Point | null = null;
  /** O ponto da tela que fica parado enquanto o zoom muda com a câmera solta. */
  private zoomAt: Point = { x: 0, y: 0 };
  /**
   * O botão apertado no mapa: o clique que ele vale ao soltar, ou o arraste em curso (com o último ponto da tela). Com `grab`, o arraste
   * leva a peça que está na mão (#127), segura a esta distância da base dela.
   */
  private press: { x: number; y: number; dragging: boolean; click: () => void; grab?: Point } | null = null;
  private moving = false;
  /** As texturas em pixel-art, e se estão no modo suave (o zoom de agora não é inteiro). */
  private readonly pixelArt = new Set<string>();
  private smooth = false;
  /** Quanto os nomes e avisos crescem para serem lidos de longe, e o que refazer nas mesas quando isso muda. */
  private labelSize = 1;
  private deskLabels: (() => void)[] = [];
  /** O create já rodou: a câmera e o avatar existem. */
  private ready = false;
  /** O "ir até a pessoa" pedido antes de a cena ficar pronta (#67). */
  private readonly walkGate = new UntilReady<{ target: WalkRequest; onFailed?: () => void }>();
  /** O contorno branco da mesa livre sob o ponteiro (#68), e qual zona ele mostra agora ("" = nenhuma). */
  private deskHighlight!: Phaser.GameObjects.Graphics;
  /** As áreas das mesas por perto (#109), e o que está desenhado. */
  private deskAreas!: Phaser.GameObjects.Graphics;
  private areasShown: DeskArea[] = [];
  private areasKey = "";
  /** Quem o clique cutucaria agora (#110). */
  private nudgeId: number | null = null;
  /** Desde quando a mão do cursor cutuca (#152), e se ela está do outro lado, por falta de espaço para o nome. */
  private nudgeSince = 0;
  private nudgeFlipped = false;
  /** A porta em que o clique bateria agora (#123). */
  private knockDoor: MapDoor | null = null;
  /** A sala em cuja porta fechada você está, e a da porta até onde está andando para bater. */
  private knockable: string | null = null;
  private knockOnArrival: string | null = null;
  /** O quadro na parede sob o mouse (#119). */
  private hoverBoard: MapBoard | null = null;
  /** A plaquinha de PR sob o ponteiro (#120). */
  private hoverPr: (typeof this.prBadges)[number] | null = null;
  /** A TV de cada sala (#150), e a que está sob o mouse. */
  private tvs: (MeetingTv & { image: Phaser.GameObjects.Image })[] = [];
  private hoverTv: MeetingTv | null = null;
  /** O retângulo suave que pisca em volta da TV e do quadro da sala em que a pessoa acabou de entrar; `since` null: ainda fora da tela. */
  private wallGlow!: Phaser.GameObjects.Graphics;
  private hintedWall: { rects: Rect[]; since: number | null } | null = null;
  /** O que abrir ao fim da caminhada até a parede de uma sala: o quadro ou a TV dela. */
  private wallOnArrival: { room: string; open(room: string): void } | null = null;
  /** O aparelho de som do lounge (#125), se ele está sob o mouse, e se a caminhada é até ele. */
  private musicDevice: MapProp | null = null;
  private hoverMusic = false;
  /** Os painéis de números do mapa, como ele está agora, e o que está sob o mouse. */
  private statsPieces: MapProp[] = [];
  private hoverStats: MapProp | null = null;
  private musicOnArrival = false;
  private highlightKey = "";
  /** O ponteiro está sobre o jogo (fora dele, o `activePointer` guarda a última posição). */
  private pointerInside = false;
  /** A cena está no modo de escolher a mesa ao entrar (#68): o próprio personagem some e a câmera mostra o mapa inteiro. */
  private choosingShown = false;
  /** Assento em que o avatar está sentado (null em pé). */
  private seat: Seat | null = null;
  /** Onde o avatar estava antes de sentar: ao levantar, volta para lá (o assento pode ficar dentro do móvel, como no sofá). */
  private standAt: Point | null = null;
  /** Desde quando o avatar está parado (relógio da cena, em ms). */
  private stillSince = 0;
  /** Tudo o que foi desenhado para mesas e robôs; refeito quando agentes ou mesas mudam. */
  private deskObjects: Phaser.GameObjects.GameObject[] = [];
  /** Os sprites desenhados para os robôs de cada dono (para o gancho de teste ler as texturas reais da cena, #75). */
  private robotSprites: { agent: AgentInfo; ownerName: string | null; ai: AiId; robot: Phaser.GameObjects.Sprite; accessory: Phaser.GameObjects.Sprite | null }[] = [];
  /** As plaquinhas de PR em cima dos robôs (#120). */
  private prBadges: { agent: AgentInfo; pr: PullRequest; image: Phaser.GameObjects.Image }[] = [];
  private deskSignature = "";
  /** A imagem de cada móvel que fica com a planta, para a mesa trocar de quadro com o estilo do dono (#63). */
  private readonly propImages = new Map<MapProp, Phaser.GameObjects.Image>();
  /** A caminhada automática em curso (ir até alguém, #62); null parado ou andando pelo teclado. */
  private walk: AutoWalk | null = null;

  constructor(private readonly deps: OfficeSceneDeps) {
    super("office");
    this.map = deps.map;
  }

  /** Onde os pés podem passar (#62); null antes do `create`. */
  private get grid(): WalkGrid | null {
    return this.floor?.grid ?? null;
  }

  preload(): void {
    const size = this.deps.map.tileSize;
    this.load.spritesheet(TILES_KEY, this.deps.tilesUrl, { frameWidth: size, frameHeight: size });
    for (const file of PART_FILES) this.load.image(PART_PREFIX + file, `${SPRITES_URL}/parts/${file}`);
    for (const color of ROBOT_COLORS) {
      const key = robotTextureKey(color);
      this.load.spritesheet(key, `${SPRITES_URL}/${key}.png`, { frameWidth: ROBOT_SIZE.width, frameHeight: ROBOT_SIZE.height });
    }
    for (const accessory of ROBOT_ACCESSORIES) {
      const key = robotAccessoryKey(accessory);
      if (key) this.load.spritesheet(key, `${SPRITES_URL}/${key}.png`, { frameWidth: ROBOT_SIZE.width, frameHeight: ROBOT_SIZE.height });
    }
    this.load.image(PROPS_KEY, `${SPRITES_URL}/props.png`);
    this.load.spritesheet(DOORS_KEY, `${SPRITES_URL}/doors.png`, { frameWidth: DOOR_FRAME.width, frameHeight: DOOR_FRAME.height });
    for (const id of REACTIONS) this.load.image(`${REACTION_TEXTURE_PREFIX}${id}`, `${SPRITES_URL}/reactions/${id}.png`);
  }

  create(): void {
    const { state } = this.deps;
    // O carregador do Phaser sobe cada peça como textura na GPU (81 folhas, ~61 MiB), mas elas só são lidas uma vez para
    // montar as pessoas: fica a imagem, sai a textura (#21).
    for (const file of PART_FILES) {
      const key = PART_PREFIX + file;
      if (!this.textures.exists(key)) continue;
      this.partImages.set(file, this.textures.get(key).getSourceImage() as HTMLImageElement);
      this.textures.remove(key);
    }
    this.people = new PeopleTextures({
      compose: (appearance) => composeSheet(appearance, (file) => this.partRgba(file)),
      register: (key, sheet) => this.registerPerson(key, sheet),
      unregister: (key) => this.unregisterPerson(key),
    });
    for (const key of [TILES_KEY, PROPS_KEY, DOORS_KEY, ...ROBOT_COLORS.map(robotTextureKey), ...ROBOT_ACCESSORIES.flatMap((accessory) => robotAccessoryKey(accessory) ?? [])]) {
      this.pixelArt.add(key);
      this.smoothen(key);
    }
    this.createAnimations();
    this.createAiBadges();
    this.createVoiceMarks();
    // Sem WebGL, a suavização é a do canvas: em cada bloco do mapa ela mistura o bloco vizinho na folha, e um risco aparece nas emendas (#138).
    if (this.plainCanvas()) (this.game.renderer as Phaser.Renderer.Canvas.CanvasRenderer).antialias = false;
    this.createTilemap();
    this.createProps();
    this.createDoors();
    this.placeDecor();

    const me = state.me!;
    const saved = state.players.get(me.id) ?? this.map.spawn;
    // Quem recarrega a página sentado volta no ponto do assento: começa em pé ao lado e senta de novo sozinho, se o assento estiver livre.
    const savedSeat = seatAt(this.map.seats, saved);
    const start = this.settled(savedSeat ? standSpot(savedSeat, this.floor.solids) : saved);
    // A sua aparência sai do seu jogador no estado; sem ele ainda, a de hoje pelo id.
    this.appearanceSource = state.players.get(me.id)?.appearance;
    this.textureKey = this.people.acquire(appearanceOf({ id: me.id, appearance: this.appearanceSource }));
    this.player = this.add.sprite(start.x, start.y, this.textureKey, 0).setDisplayOrigin(PERSON_FRAME / 2, FOOT_Y);
    this.nameTag = this.label(me.name);
    this.myStatusDot = this.createStatusDot();
    this.myVoiceMark = this.createVoiceMark();
    this.myLiveBadge = new LiveBadge(this, LABEL_DEPTH);
    this.myFocusTag = new FocusTag(this, LABEL_DEPTH);
    this.myBubble = new BubbleView(this, BUBBLE_DEPTH);
    this.tip = this.add
      .text(0, 0, "", { fontFamily: "monospace", fontSize: "8px", color: "#f4f1e8", backgroundColor: "#1d2027e0", padding: { x: 3, y: 1 }, resolution: 4 })
      .setOrigin(0.5, 1)
      .setDepth(BUBBLE_DEPTH + 1)
      .setVisible(false);
    this.nudgeTip = this.add
      .text(0, 0, "", { fontFamily: "Fredoka, sans-serif", fontSize: "15px", fontStyle: "600", color: "#fbfaf5", resolution: 1, ...OUTLINE, strokeThickness: 3 })
      .setOrigin(0, 0)
      .setDepth(BUBBLE_DEPTH + 1)
      .setVisible(false);
    // A letra é a dos botões: sem esperar por ela, o primeiro texto sairia em outra.
    void document.fonts.load("600 15px Fredoka").then(() => this.nudgeTip.active && this.nudgeTip.updateText());
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, () => {
      this.placeOnPixel(this.player, this.nameTag);
      // Os pontinhos não aparecem em cima de si mesmo: você sabe que está digitando.
      const meId = this.deps.state.me?.id;
      const mePlayer = meId !== undefined ? this.deps.state.players.get(meId) : undefined;
      this.placeStatusDot(this.myStatusDot, this.nameTag, mePlayer ? (mePlayer.status ?? "available") : undefined, mePlayer?.focus);
      this.placeVoiceMark(this.myVoiceMark, this.nameTag, meId);
      this.placeLiveBadge(this.myLiveBadge, this.nameTag, this.myVoiceMark, mePlayer?.sharing);
      this.player.setAlpha(this.alphaFor(mePlayer?.status));
      const lift = this.placeFocusTag(this.myFocusTag, this.nameTag, mePlayer);
      if (meId !== undefined) this.placeBubble(this.myBubble, meId, false, this.player.x, this.nameTag, lift);
      this.placeCamera();
    });

    this.zoom = this.targetZoom = this.deps.zoom();
    // Sem WebGL, arredondar é ao pixel do mapa, e não ao da tela: o boneco tremeria contra o chão, que já para num pixel da tela.
    this.cameras.main.setRoundPixels(!this.plainCanvas());

    const keyboard = this.input.keyboard!;
    // Só as setas são capturadas: Espaço e Shift continuam livres para os botões da página.
    const { UP, DOWN, LEFT, RIGHT } = Phaser.Input.Keyboard.KeyCodes;
    // As reações são imagens de 72 px reduzidas no mapa: suavizar só elas (o resto é pixel-art e fica sem filtro).
    for (const id of REACTIONS) this.textures.get(`${REACTION_TEXTURE_PREFIX}${id}`).setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.cursors = keyboard.addKeys({ up: UP, down: DOWN, left: LEFT, right: RIGHT }) as ArrowKeys;
    // false: as letras não são capturadas pelo jogo e continuam chegando aos campos de texto.
    this.wasd = keyboard.addKeys("W,A,S,D", false) as WasdKeys;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (this.walk && this.input.keyboard?.enabled === true && stopsWalk(event.code)) this.stopWalk();
      const reaction = reactionForKey(event.key, event.code, event.repeat, this.input.keyboard?.enabled === true);
      if (reaction) this.deps.onReact(reaction);
      if (this.input.keyboard?.enabled === true) this.onZoomKey(event.key);
    };
    // Direto no documento, e não pelo `keydown` do Phaser: o dele sai de uma fila processada por quadro e, com teclas
    // rápidas, chegou a entregar a mesma tecla duas vezes (1, 2, 3 viravam duas reações "thumbs").
    document.addEventListener("keydown", onKeyDown);
    this.setKeyboardEnabled(this.keyboardWanted);

    // O clique só avisa a página (abrir "Meus agentes" na própria mesa): não anda, e não tira o foco de nenhum campo.
    // Só o botão principal: o direito e o do meio não abrem nada. Vale ao soltar, no que estava sob o mouse ao apertar: até lá, pode
    // ser o começo de um arraste (#138).
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      if (pointer.button !== 0) return;
      const at = { x: pointer.worldX, y: pointer.worldY };
      this.press = { x: pointer.x, y: pointer.y, dragging: false, ...(this.draft ? this.pressPiece(this.draft, at) : { click: this.clickAt(at) }) };
    });
    const onRelease = (pointer: Phaser.Input.Pointer) => {
      if (pointer.button !== 0) return;
      const press = this.press;
      this.press = null;
      if (press && !press.dragging) press.click();
      else if (press?.grab) this.draft?.drop();
    };
    this.input.on(Phaser.Input.Events.POINTER_UP, onRelease);
    this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, onRelease);
    // Direto no canvas: o Phaser junta os eventos por quadro, e a pinça precisa do `preventDefault` para não dar zoom na página.
    const canvas = this.game.canvas;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!this.choosingShown) this.zoomTo(wheelZoom(this.targetZoom, event), { x: event.offsetX, y: event.offsetY });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    // O contorno da mesa livre (#68): no chão, abaixo de móveis e pessoas.
    this.deskAreas = this.add.graphics().setDepth(SPRITE_DEPTH - 2);
    this.deskHighlight = this.add.graphics().setDepth(SPRITE_DEPTH - 1);
    this.wallGlow = this.add.graphics().setDepth(SPRITE_DEPTH - 1).setVisible(false);
    this.heldMark = this.add.graphics().setDepth(SPRITE_DEPTH - 1);
    this.swapArrow = this.add.graphics().setDepth(SMALL_TEXT_DEPTH);
    this.input.on(Phaser.Input.Events.GAME_OVER, () => (this.pointerInside = true));
    this.input.on(Phaser.Input.Events.GAME_OUT, () => (this.pointerInside = false));
    this.input.on(Phaser.Input.Events.POINTER_MOVE, (pointer: Phaser.Input.Pointer) => {
      this.pointerInside = true;
      this.drag(pointer);
      this.carry(pointer);
    });

    const unsubscribe = state.subscribe(() => this.sync());
    const offLiveChat = state.onLiveChat((entry) => this.bubbles.showMessage(entry.fromId, entry.text, performance.now()));
    const offLiveReaction = state.onLiveReaction((playerId, reaction) => this.bubbles.showReaction(playerId, reaction, performance.now()));
    const offPushedBack = state.onPushedBack((at) => this.pushBack(at));
    // Trocar de idioma não chega pelo estado do escritório: redesenha as etiquetas do mapa ("livre", "fechada"…) na hora.
    const offLang = onLangChange(() => this.sync());
    // Para os testes E2E: só lê o que já vai para todo mundo (a posição, pelo `move`) ou está na tela (a aparência).
    const hook: WorkforcesHook = {
      view: () => ({ x: this.cameras.main.midPoint.x, y: this.cameras.main.midPoint.y, zoom: this.cameras.main.zoom, following: this.away === null }),
      position: () => ({ x: this.player.x, y: this.player.y }),
      appearanceKeyOf: (name) => this.appearanceKeyOf(name),
      positionOf: (name) => this.positionOf(name),
      myDeskId: () => state.me?.deskId ?? null,
      choosing: () => this.deps.state.choosing,
      freeDeskIds: () => this.map.desks.filter((desk) => this.deps.state.desks.get(desk.id)?.ownerId === null).map((desk) => desk.id),
      deskScreenPoint: (deskId) => this.deskScreenPoint(deskId),
      deskScreenZone: (deskId) => this.deskScreenZone(deskId),
      doorScreenPoint: (doorId) => {
        const door = this.map.doors.find((candidate) => candidate.id === doorId);
        return door ? this.toPage(door.zone.x + door.zone.width / 2, door.zone.y + DOOR_FOOT - 20) : null;
      },
      boardScreenPoint: (boardId) => {
        const board = this.map.boards.find((candidate) => candidate.id === boardId);
        return board ? this.toPage(board.zone.x + board.zone.width / 2, board.zone.y + board.zone.height / 2) : null;
      },
      tvs: () =>
        this.tvs.map(({ prop, room, image }) => {
          const { x, y, width, height } = pieceImage(prop);
          return { room, shows: image.frame.name, ...this.toPage(x + width / 2, y + height / 2) };
        }),
      wallHints: () => (this.hintedWall && this.hintedWall.since !== null ? this.hintedWall.rects.length : 0),
      robotScreenPoint: (ownerName) => {
        const entry = this.robotSprites.find((candidate) => candidate.ownerName === ownerName);
        return entry ? this.toPage(entry.robot.x, entry.robot.y - ROBOT_SIZE.height / 2) : null;
      },
      personScreenPoint: (name) => {
        const at = this.positionOf(name);
        return at ? this.toPage(at.x, at.y - HOVER_BODY.height / 2) : null;
      },
      robotAlerts: () => [...this.deps.state.attention.keys()].filter((id) => this.deps.state.agents.has(id)),
      robotAisOf: (name) => this.robotSprites.filter((entry) => entry.ownerName === name).map((entry) => entry.ai),
      robotPointsOf: (name) =>
        this.robotSprites
          .filter((entry) => entry.ownerName === name)
          .map(({ agent, robot }) => ({ label: agent.label, ...this.toPage(robot.x, robot.y - ROBOT_SIZE.height / 2) })),
      robotsOf: (name) =>
        this.robotSprites
          .filter((entry) => entry.ownerName === name)
          .map((entry) => ({ texture: entry.robot.texture.key, accessory: entry.accessory ? entry.accessory.texture.key : null })),
      prBadgesOf: (name) =>
        this.prBadges
          .filter(({ agent }) => agent.ownerName === name)
          .map(({ agent, pr, image }) => {
            const { centerX, centerY } = image.getBounds();
            return { label: agent.label, number: pr.number, ci: pr.ci, ...this.toPage(centerX, centerY) };
          }),
      voiceMarkOf: (name) => {
        const person = [...this.deps.state.players.values()].find((player) => player.name === name);
        return person ? this.deps.voiceMark(person.id) : null;
      },
      liveBadgeOf: (name) => {
        const person = [...this.deps.state.players.values()].find((player) => player.name === name);
        const badge = person?.id === this.deps.state.me?.id ? this.myLiveBadge : person && this.remotes.get(person.id)?.liveBadge;
        return badge?.shown() ?? null;
      },
      deskNoteOf: (ownerName) => {
        const desk = [...this.deps.state.desks.values()].find((candidate) => candidate.ownerName === ownerName);
        return (desk && this.shownNotes.get(desk.id)) ?? null;
      },
      focusTagOf: (name) => {
        const person = [...this.deps.state.players.values()].find((player) => player.name === name);
        const above = (person?.id === this.deps.state.me?.id ? this.myFocusTag : person && this.remotes.get(person.id)?.focusTag)?.shown() ?? null;
        if (above !== null) return { text: above, on: "name" };
        const desk = [...this.deskFocus].find(([deskId]) => this.deps.state.desks.get(deskId)?.ownerId === person?.id);
        return desk ? { text: focusTag(desk[1]), on: "desk" } : null;
      },
      deskAreas: () => this.areasShown.map(({ deskId, closed }) => ({ deskId, closed })),
      doors: () => this.doorsShown.map((door, index) => ({ ...door, way: this.doors[index]!.way })),
      pieces: () => [...this.pieceImages.keys()].map(({ sprite, x, y }) => ({ sprite, x, y })),
      mapScreenPoint: (x, y) => this.toPage(x, y),
      hoverTip: () => [this.tip, this.nudgeTip].find((tip) => tip.visible)?.text ?? null,
      hoverTipRect: () => {
        const shown = [this.tip, this.nudgeTip].find((tip) => tip.visible);
        if (!shown) return null;
        const { left, top, right, bottom } = shown.getBounds();
        const [from, to] = [this.toPage(left, top), this.toPage(right, bottom)];
        return { x0: from.x, y0: from.y, x1: to.x, y1: to.y };
      },
      bubbleOf: (name) => {
        const person = [...this.deps.state.players.values()].find((player) => player.name === name);
        const content = person ? this.bubbles.content(person.id, false, performance.now()) : null;
        return content?.kind === "message" ? content.lines.join(" ") : null;
      },
      sheetDigest: (appearance) => sheetDigest(composeSheet(appearance, (file) => this.partRgba(file))),
    };
    (window as WindowWithHook).__workforces = hook;
    const cleanup = () => {
      unsubscribe();
      offLiveChat();
      offLiveReaction();
      offPushedBack();
      offLang();
      this.offDraft?.();
      document.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("wheel", onWheel);
      if ((window as WindowWithHook).__workforces === hook) delete (window as WindowWithHook).__workforces;
    };
    // game.destroy() destrói a cena sem passar por SHUTDOWN: escuta os dois.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.ready = true;
    this.sync();
    const early = this.walkGate.ready();
    if (early && !this.tryWalk(early.target)) early.onFailed?.();
  }

  private deskScreenZone(deskId: string): { x0: number; y0: number; x1: number; y1: number } | null {
    const desk = this.map.desks.find((candidate) => candidate.id === deskId);
    if (!desk) return null;
    const a = this.toPage(desk.zone.x, desk.zone.y);
    const b = this.toPage(desk.zone.x + desk.zone.width, desk.zone.y + desk.zone.height);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }

  /** Um ponto do mapa em coordenadas da página, com a câmera de agora. */
  private toPage(x: number, y: number): Point {
    const camera = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const scale = rect.width / this.scale.width;
    return { x: rect.left + (x - camera.worldView.x) * camera.zoom * scale, y: rect.top + (y - camera.worldView.y) * camera.zoom * scale };
  }

  /** O inverso de `toPage`: um ponto da página em coordenadas do mapa. */
  private toMap(page: Point): Point {
    const camera = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const scale = camera.zoom * (rect.width / this.scale.width);
    return { x: camera.worldView.x + (page.x - rect.left) / scale, y: camera.worldView.y + (page.y - rect.top) / scale };
  }

  /** O robô neste ponto da página (#83): o da frente, se houver mais de um; null fora de todos. */
  robotAt(page: Point): AgentInfo | null {
    return this.robotEntryAt(page)?.agent ?? null;
  }

  private robotEntryAt(page: Point): (typeof this.robotSprites)[number] | null {
    if (!this.ready || this.choosingShown || this.draft) return null;
    const hit = this.robotSprites.filter(({ robot }) => {
      const a = this.toPage(robot.x - ROBOT_SIZE.width / 2, robot.y - ROBOT_SIZE.height);
      const b = this.toPage(robot.x + ROBOT_SIZE.width / 2, robot.y);
      return page.x >= a.x && page.x <= b.x && page.y >= a.y && page.y <= b.y;
    });
    return hit.reduce<(typeof hit)[number] | null>((front, entry) => (front === null || entry.robot.y > front.robot.y ? entry : front), null);
  }

  /** A mesa neste ponto da página (#164); null fora de todas, escolhendo a mesa ou decorando. */
  deskIdAt(page: Point): string | null {
    if (!this.ready || this.choosingShown || this.draft) return null;
    return deskAt(this.map, this.toMap(page))?.id ?? null;
  }

  private deskScreenPoint(deskId: string): Point | null {
    const desk = this.map.desks.find((candidate) => candidate.id === deskId);
    if (!desk) return null;
    return this.toPage(desk.zone.x + desk.zone.width / 2, desk.zone.y + desk.zone.height / 2);
  }

  /** Liga/desliga as teclas do jogo (desligadas enquanto alguém digita num campo ou com um modal aberto). */
  setKeyboardEnabled(enabled: boolean): void {
    this.keyboardWanted = enabled;
    const keyboard = this.input?.keyboard;
    if (!keyboard) return;
    keyboard.enabled = enabled;
    if (enabled) {
      keyboard.enableGlobalCapture();
    } else {
      keyboard.disableGlobalCapture();
      keyboard.resetKeys();
    }
  }

  /** O painel do terminal cobre a direita do canvas: a câmera leva o avatar para o meio do que sobra. */
  setPanelOpen(open: boolean): void {
    this.panelOpen = open;
  }

  /** Mostra a própria reação na hora, sem esperar o servidor (ele não devolve `playerReacted` a quem reagiu, #59). */
  showOwnReaction(reaction: Reaction): void {
    const meId = this.deps.state.me?.id;
    if (meId !== undefined) this.bubbles.showReaction(meId, reaction, performance.now());
  }

  /**
   * Anda sozinho até `target`, desviando de paredes e móveis (#62): o caminho sai da posição de agora (sentado, de onde ele
   * levanta). False se não há caminho; aí nada muda.
   */
  walkTo(target: Point): boolean {
    if (!this.ready || !this.grid) return false;
    const here = { x: this.player.x, y: this.player.y };
    const from = this.seat ? (this.standAt ?? here) : here;
    this.syncClosedDesks(from);
    const path = findPath(this.grid, from, target);
    if (!path) return false;
    // Primeiro ao centro da própria célula: dali em diante, cada trecho segue a grade (sem roçar quina de móvel).
    const start = this.grid.nearestFree(from);
    if (this.seat) this.standUp();
    this.walk = { route: start ? [start, ...path] : path, progress: null };
    this.knockOnArrival = null;
    this.wallOnArrival = null;
    this.musicOnArrival = false;
    return true;
  }

  /**
   * Ir até a pessoa (#62) ou a sala (#122). Pedido antes de a cena ficar pronta: guardado e feito no fim do `create` (#67), sem o aviso
   * falso de "sem caminho". `onFailed`: não há caminho, ou a pessoa já saiu.
   */
  walkOnRequest(target: WalkRequest, onFailed?: () => void): void {
    if (!this.walkGate.offer({ target, onFailed })) return;
    if (!this.tryWalk(target)) onFailed?.();
  }

  private tryWalk(target: WalkRequest): boolean {
    if ("knockOn" in target) return this.tryWalkToDoor(target.knockOn);
    if ("board" in target) return this.tryWalkToBoard(target.board);
    if ("tv" in target) return this.tryWalkToTv(target.tv);
    if ("music" in target) return this.tryWalkToMusic();
    if ("myDesk" in target) {
      this.walkToMyDesk();
      return true;
    }
    return "personId" in target ? this.tryWalkToPerson(target.personId) : this.tryWalkToRoom(target.room);
  }

  /** Vai até a frente da porta fechada e bate ao chegar (#123); já na frente dela, bate daqui. */
  private tryWalkToDoor(doorId: string): boolean {
    const { state } = this.deps;
    const { map } = this;
    const door = map.doors.find((candidate) => candidate.id === doorId);
    if (!door || door.room === null || !this.grid) return false;
    // Abriu, ou você ganhou o convite, entre o clique e agora: não há em que bater.
    if (!state.isShut(door.room)) return true;
    if (atDoorOf(map, door.room, this.player)) {
      this.deps.onKnock(door.room);
      return true;
    }
    this.syncClosedDesks((this.seat && this.standAt) || { x: this.player.x, y: this.player.y });
    for (const spot of knockSpots(map, { ...door, room: door.room })) {
      const target = this.grid.nearestFree(spot);
      if (!target || !atDoorOf(map, door.room, target) || !this.walkTo(target)) continue;
      this.knockOnArrival = door.room;
      return true;
    }
    return false;
  }

  private tryWalkToBoard(boardId: string): boolean {
    const board = this.map.boards.find((candidate) => candidate.id === boardId);
    return board !== undefined && this.tryWalkToWall(board.room, [boardSpot(board)], this.deps.onBoard);
  }

  private tryWalkToTv(room: string): boolean {
    const tv = this.tvs.find((candidate) => candidate.room === room);
    return tv !== undefined && this.tryWalkToWall(room, tvSpots(tv), this.deps.onTv);
  }

  /** Vai até o que está na parede da sala, o quadro (#119) ou a TV (#150), e o abre ao chegar; já dentro da sala, abre daqui. */
  private tryWalkToWall(room: string, spots: readonly Point[], open: (room: string) => void): boolean {
    const { map } = this;
    if (!this.grid) return false;
    if (roomAt(map, this.player) === room) {
      open(room);
      return true;
    }
    this.syncClosedDesks((this.seat && this.standAt) || { x: this.player.x, y: this.player.y });
    for (const spot of spots) {
      const target = this.grid.nearestFree(spot);
      if (!target || roomAt(map, target) !== room || !this.walkTo(target)) continue;
      this.wallOnArrival = { room, open };
      return true;
    }
    return false;
  }

  /** Vai até o aparelho de som e mostra a música ao chegar (#125); já no lounge, mostra daqui, sem levantar quem está sentado. */
  private tryWalkToMusic(): boolean {
    const { map, musicDevice } = this;
    if (!musicDevice || !this.grid) return false;
    if (inMusic(map, this.player, false)) {
      this.deps.onMusic();
      return true;
    }
    this.syncClosedDesks((this.seat && this.standAt) || { x: this.player.x, y: this.player.y });
    if (!musicSpots(this.grid, map, musicDevice, this.player).some((spot) => this.walkTo(spot))) return false;
    this.musicOnArrival = true;
    return true;
  }

  /** Vai para a cadeira da própria mesa (#177). Já na mesa, sem mesa ou sem caminho, fica onde está: a pessoa não pediu para andar. */
  private walkToMyDesk(): void {
    const { map } = this;
    const desk = map.desks.find(({ id }) => id === this.deps.state.me?.deskId);
    if (!desk || !this.grid || deskAt(map, this.player)?.id === desk.id) return;
    this.syncClosedDesks((this.seat && this.standAt) || { x: this.player.x, y: this.player.y });
    const chair = map.seats.find((seat) => deskAt(map, seat)?.id === desk.id);
    const target = (chair && this.grid.nearestFree(chair)) ?? deskTarget(this.grid, desk, map.seats);
    if (target) this.walkTo(target);
  }

  /** Vai até a sala (#122): o chão livre mais perto do meio dela. */
  private tryWalkToRoom(roomId: string): boolean {
    const room = this.map.rooms.find((candidate) => candidate.id === roomId);
    if (!room || !this.grid) return false;
    this.syncClosedDesks((this.seat && this.standAt) || { x: this.player.x, y: this.player.y });
    const { x, y, width, height } = room.zone;
    const target = this.grid.nearestFree({ x: x + width / 2, y: y + height / 2 });
    return target !== null && this.walkTo(target);
  }

  /**
   * Vai até a pessoa (#62): à mesa dela (dentro da zona, fora dos assentos, para o painel da mesa abrir ao chegar) ou, sem
   * mesa, para perto de onde ela está agora. False se ela não está no escritório, se é você, ou se não há caminho.
   */
  private tryWalkToPerson(personId: number): boolean {
    const { state } = this.deps;
    const { map } = this;
    const person = state.players.get(personId);
    if (!this.grid || !person || personId === state.me?.id) return false;
    this.syncClosedDesks((this.seat && this.standAt) || { x: this.player.x, y: this.player.y });
    let deskId: string | null = null;
    for (const desk of state.desks.values()) if (desk.ownerId === personId) deskId = desk.id;
    const spot = deskId === null ? undefined : map.desks.find((desk) => desk.id === deskId);
    // Sem mesa e numa sala fechada para você (#122): não há como chegar, e o aviso diz por quê.
    const room = roomAt(map, person);
    if (!spot && room !== null && room !== this.room && state.isShut(room)) {
      this.deps.onShutRoom(room);
      return true;
    }
    // Mesa fechada (#109): vai até a borda, no ponto mais perto da pessoa.
    const target = (spot ? deskTarget(this.grid, spot, map.seats) : null) ?? personTarget(this.grid, person);
    return target !== null && this.walkTo(target);
  }

  /** Ir de `from` para `to` é entrar numa mesa fechada (#109) ou numa sala fechada (#122)? Só num servidor que garante a regra. */
  private refuses(from: Point, to: Point): boolean {
    const { state } = this.deps;
    const { map } = this;
    if (roomRefuses(map, (room) => state.isShut(room), from, to)) return true;
    return state.me !== null && state.features.includes(FEATURE_DESK_BUBBLE) && deskRefuses(map, state.desks, state.me.id, from, to);
  }

  /** As mesas (#109) e as salas (#122) fechadas viram parede no caminho automático. */
  private syncClosedDesks(at: Point): void {
    const { state } = this.deps;
    const { map } = this;
    const desks = state.me && state.features.includes(FEATURE_DESK_BUBBLE) ? blockedZones(map, state.desks, state.me.id, at) : [];
    this.grid?.setBlocked([...desks, ...shutRooms(map, (room) => state.isShut(room), at)]);
  }

  /** Avisa que a sala à frente está fechada (#122); de novo só depois de parar de empurrar a porta. */
  private bumpRoom(from: Point, to: Point | null): void {
    const { state } = this.deps;
    const { map } = this;
    const room = to && roomRefuses(map, (id) => state.isShut(id), from, to) ? roomAt(map, to) : null;
    // Num servidor com a batida (#123), quem está na porta já lê isso no alto, com o botão.
    if (room !== null && room !== this.bumped && !state.features.includes(FEATURE_KNOCK)) this.deps.onShutRoom(room);
    this.bumped = room;
  }

  /** O servidor recusou o passo (a mesa fechou bem na hora de entrar, #109): volta à posição que vale. */
  private pushBack(at: Point): void {
    this.walk = null;
    this.seat = null;
    this.standAt = null;
    this.player.setPosition(at.x, at.y);
    // Com a janela fora da tela o jogo não roda: a página precisa saber já onde você está, para ouvir quem está perto.
    this.deps.onMove({ x: at.x, y: at.y, dir: this.dir, moving: false });
  }

  /** Para a caminhada automática (#106): quem fica Ocupado no caminho até alguém não chega lá. */
  halt(): void {
    if (this.ready) this.stopWalk();
  }

  /** Interrompe a caminhada automática e para o personagem (#62). */
  private stopWalk(): void {
    this.walk = null;
  }

  update(time: number, delta: number): void {
    this.setZoom(this.animated() ? glide(this.zoom, this.targetZoom, delta) : this.targetZoom);
    this.updateDeskHighlight(time);
    this.animateMusic(time);
    this.updateTvs();
    this.updateWallHint(time);
    this.updateSwapArrow(time);
    // Escolhendo a mesa (#68): o próprio personagem não está no escritório (não anda, não senta, não manda posição).
    if (!this.choosingShown) this.updateMe(time, delta);
    this.updateRemotes(delta);
    this.updateDeskAreas();
    this.updateDoors(delta);
    this.updateHoverTip();
  }

  private createDoors(): void {
    this.doors = this.map.doors.map(() => ({ step: 0, way: "up" as const, sign: null, image: this.add.image(0, 0, DOORS_KEY, 0).setOrigin(0, 0), cap: this.add.image(0, 0, DOORS_KEY, doorCapFrame(this.map.doorStyle)).setOrigin(0, 0) }));
    this.updateDoors(0);
  }

  /** Abre e encosta as portas conforme quem está por perto (#121). */
  private updateDoors(delta: number): void {
    const { state } = this.deps;
    const { map } = this;
    if (map.doors.length === 0) return;
    const people = [...this.remotes.values()].map(({ sprite }) => ({ point: { x: sprite.x, y: sprite.y }, me: false }));
    if (this.player && !this.choosingShown) people.push({ point: { x: this.player.x, y: this.player.y }, me: true });
    this.doorsShown = doorViews(map, people, new Set([...state.meetings.values()].filter((meeting) => meeting.closed).map((meeting) => meeting.room)), (room) => !state.isShut(room));
    const animated = this.animated();
    for (const [index, door] of this.doors.entries()) {
      const { open, closed, covers, way } = this.doorsShown[index]!;
      // O lado se escolhe com a porta encostada: quem atravessa não a faz virar no meio do caminho.
      if (door.step === 0) door.way = way;
      door.step = nextDoorStep(door.step, open, delta, animated);
      const signed = closed && !open ? lang() : null;
      if (signed !== (door.sign?.lang ?? null)) {
        door.sign?.board.destroy();
        const middle = doorSignAt(map.doors[index]!);
        door.sign = signed === null ? null : { lang: signed, board: this.labelGroup(middle, signParts(this, 0, t("map.closed"), CLOSED_SIGN_COLOR).parts) };
      }
      door.sign?.board.setScale(this.labelSize);
      const { x, y, frame, base } = doorImage(map.doors[index]!, map.doorStyle, Math.round(door.step), door.way, closed);
      door.image.setPosition(x, y).setFrame(frame).setDepth(SPRITE_DEPTH + base);
      door.cap.setPosition(x, y).setDepth(SPRITE_DEPTH + base).setAlpha(nextCapAlpha(door.cap.alpha, covers, delta, animated));
    }
  }

  /** A área das mesas com dono por perto (#109); nada durante a escolha da mesa, nem num servidor sem a bolha. */
  private updateDeskAreas(): void {
    const { state } = this.deps;
    const { map } = this;
    const on = !this.choosingShown && state.features.includes(FEATURE_DESK_BUBBLE);
    const areas = on ? shownAreas(map, state.desks, { x: this.player.x, y: this.player.y }) : [];
    const key = areas.map(({ deskId, closed }) => `${deskId}:${closed}`).join();
    if (key === this.areasKey) return;
    this.areasKey = key;
    this.areasShown = areas;
    this.deskAreas.clear();
    for (const { zone, closed } of areas) {
      const color = closed ? AREA_CLOSED : AREA_OPEN;
      this.deskAreas.fillStyle(color, 0.12).fillRect(zone.x, zone.y, zone.width, zone.height);
      this.deskAreas.lineStyle(2, color, 0.8).strokeRect(zone.x + 1, zone.y + 1, zone.width - 2, zone.height - 2);
    }
  }

  /** Quem está no mapa, onde a cena desenha cada um (para o mouse). */
  private peopleOnMap(): MapPerson[] {
    const { state } = this.deps;
    const people: MapPerson[] = [...this.remotes].map(([id, { sprite }]) => ({ id, me: false, status: state.players.get(id)?.status ?? "available", x: sprite.x, y: sprite.y }));
    if (state.me) people.push({ id: state.me.id, me: true, status: "available", x: this.player.x, y: this.player.y });
    return people;
  }

  /** Quem o clique neste ponto do mapa cutucaria (#110); null se não é ninguém que dê para cutucar. */
  private nudgeTargetAt(at: Point | null): number | null {
    if (!at || this.choosingShown) return null;
    const robotY = this.robotEntryAt(this.toPage(at.x, at.y))?.robot.y ?? null;
    return nudgeTarget(this.peopleOnMap(), at, robotY, this.deps.state.features);
  }

  /** A plaquinha de PR neste ponto (#120), com uma folga: ela é pequena. */
  private prBadgeAt(at: Point | null): (typeof this.prBadges)[number] | null {
    if (at === null || this.choosingShown) return null;
    return this.prBadges.find(({ image }) => Phaser.Geom.Rectangle.Inflate(image.getBounds(), 1, 1).contains(at.x, at.y)) ?? null;
  }

  /** A porta em que o clique neste ponto bateria (#123); null se não há nenhuma. */
  private knockDoorAt(at: Point | null): MapDoor | null {
    const { state } = this.deps;
    const { map } = this;
    if (this.choosingShown || !state.features.includes(FEATURE_KNOCK)) return null;
    return knockDoorAt(map, (room) => state.isShut(room) && state.knocking !== room, at);
  }

  /** O quadro na parede neste ponto (#119); null sem nenhum, ou num servidor sem quadro. */
  private boardAt(at: Point | null): MapBoard | null {
    const { state } = this.deps;
    const { map } = this;
    return this.choosingShown || !state.features.includes(FEATURE_BOARD) ? null : boardAt(map, at);
  }

  /** O aparelho de som neste ponto do mapa (#125)? Nunca num servidor sem música. */
  private musicAt(at: Point | null): boolean {
    return at !== null && this.musicDevice !== null && !this.choosingShown && this.deps.state.features.includes(FEATURE_MUSIC) && this.onPiece(this.musicDevice, at);
  }

  /** O retângulo do aparelho de som em coordenadas da página, para o cartão ficar em cima dele. */
  musicRect(): PageRect | null {
    return this.ready && this.musicDevice ? this.pageRect(this.musicDevice) : null;
  }

  /** O painel de números neste ponto do mapa (#176)? Nunca num servidor que não conta. */
  private statsAt(at: Point | null): MapProp | null {
    if (at === null || this.choosingShown || !this.deps.state.features.includes(FEATURE_STATS)) return null;
    return this.statsPieces.find((piece) => this.onPiece(piece, at)) ?? null;
  }

  /** O retângulo do painel de números deste ponto em coordenadas da página; null se ele já não está ali. */
  statsRect(at: Point): PageRect | null {
    const piece = this.ready ? this.statsPieces.find(({ x, y }) => x === at.x && y === at.y) : undefined;
    return piece ? this.pageRect(piece) : null;
  }

  /** O aparelho se mexe enquanto há música (o disco gira, a luz pisca); parado sem as animações, na escolha da mesa e em Decorar. */
  private animateMusic(time: number): void {
    const device = this.musicDevice;
    const image = device && this.pieceImages.get(device);
    if (!device || !image) return;
    const moving = this.animated() && !this.choosingShown && !this.draft && this.deps.state.features.includes(FEATURE_MUSIC);
    const step = moving ? Math.floor((time / 1000) * MUSIC_FPS) % MUSIC_FRAMES : 0;
    const frame = step === 0 ? device.sprite : `${device.sprite}-${step}`;
    if (image.frame.name !== frame && this.ensurePropFrame(frame)) image.setFrame(frame, false, false);
  }

  /** A TV neste ponto do mapa (#150); null sem nenhuma, ou num servidor sem reuniões. */
  private meetingTvAt(at: Point | null): MeetingTv | null {
    return this.choosingShown || !this.deps.state.features.includes(FEATURE_MEETING) ? null : tvAt(this.tvs, at);
  }

  /** O retângulo da TV da sala em coordenadas da página, para o cartão ficar preso a ela. */
  tvRect(room: string): PageRect | null {
    const tv = this.ready ? this.tvs.find((candidate) => candidate.room === room) : undefined;
    return tv ? this.pageRect(tv.prop) : null;
  }

  /** Durante uma reunião, a TV da sala fica ligada e troca de imagem (#150). */
  private updateTvs(): void {
    for (const { room, image } of this.tvs) {
      const frame = tvFrame(image.frame.name, this.deps.state.meetings.get(room)?.hostId ?? null, this.animated(), Date.now());
      if (image.frame.name !== frame && this.ensurePropFrame(frame)) image.setFrame(frame, false, false);
    }
  }

  /** Quem entra na sala vê a TV e o quadro dela piscarem de leve, para notar que dá para clicar neles; quem já vai até um deles, não. */
  private hintWall(room: string | null): void {
    const { features } = this.deps.state;
    const rects = room === null || this.wallOnArrival !== null ? [] : hintRects(this.map, room, { tv: features.includes(FEATURE_MEETING), board: features.includes(FEATURE_BOARD) });
    this.hintedWall = null;
    this.wallGlow.setVisible(false);
    if (rects.length === 0) return;
    this.hintedWall = { rects, since: null };
    this.wallGlow.clear();
    for (const { x, y, width, height } of rects) {
      for (const [index, alpha] of WALL_GLOW.entries()) this.wallGlow.lineStyle(1, WALL_GLOW_COLOR, alpha).strokeRect(x - index - 0.5, y - index - 0.5, width + 2 * index + 1, height + 2 * index + 1);
    }
  }

  /** O brilho começa quando os dois aparecem na tela, e some no fim do tempo dele ou quando a pessoa começa a decorar. */
  private updateWallHint(time: number): void {
    const hint = this.hintedWall;
    if (!hint) return;
    if (this.draft || (hint.since !== null && time - hint.since > WALL_HINT_MS)) {
      this.hintedWall = null;
      this.wallGlow.setVisible(false);
      return;
    }
    if (hint.since === null) {
      if (!hintInView(hint.rects, this.cameras.main.worldView)) return;
      hint.since = time;
    }
    this.wallGlow.setVisible(true).setAlpha(wallHint(time - hint.since, this.animated()));
  }

  /** O clique no que está na parede de uma sala; com ela fechada para a pessoa, vale como o clique na porta (#123). */
  private clickWall(room: string, open: () => void): void {
    const { state } = this.deps;
    if (!state.isShut(room)) return open();
    const door = this.map.doors.find((candidate) => candidate.room === room);
    if (!door || !state.features.includes(FEATURE_KNOCK)) this.deps.onShutRoom(room);
    else if (state.knocking !== room) this.deps.onDoorClick(door.id);
  }

  /** A dica do mouse: "Cutucar Fulano" (#110) ou a cota do robô (#92); nunca durante a escolha da mesa (#68). */
  private updateHoverTip(): void {
    const { state } = this.deps;
    const at = this.choosingShown || this.draft ? null : this.hoverPoint();
    this.nudgeTip.setVisible(false);
    if (this.hoverPr) {
      const badge = this.hoverPr.image.getBounds();
      this.showTip(prTip(this.hoverPr.pr), { x: badge.centerX, y: badge.bottom }, badge.top - 2);
      return;
    }
    if (at && this.nudgeId !== null) {
      this.showNudgeTip(t("nudge.action", { name: state.players.get(this.nudgeId)?.name ?? "" }), at);
      return;
    }
    const entry = at ? this.robotEntryAt(this.toPage(at.x, at.y)) : null;
    if (entry) {
      // Quem está na frente sob o mouse tampa o robô.
      const person = hoverTarget(this.peopleOnMap(), at);
      const quota = person === null || entry.robot.y > person.y ? this.deps.quotaTip(entry.agent) : null;
      if (quota !== null) {
        this.showTip(quota, entry.robot, entry.robot.y - ROBOT_SIZE.height - ROBOT_TIP_GAP * this.labelSize);
        return;
      }
    }
    if (this.knockDoor) {
      const { zone } = this.knockDoor;
      this.showTip(t("knock.action"), { x: zone.x + zone.width / 2, y: zone.y + DOOR_FOOT }, zone.y + DOOR_TOP);
      return;
    }
    if (this.hoverBoard && !state.isShut(this.hoverBoard.room)) {
      const { zone } = this.hoverBoard;
      this.showTip(t("board.open"), { x: zone.x + zone.width / 2, y: zone.y + zone.height }, zone.y - ROBOT_TIP_GAP);
      return;
    }
    if (this.hoverTv) {
      const { room, prop } = this.hoverTv;
      const { y } = pieceImage(prop);
      const meeting = state.meetings.get(room);
      const text = !meeting ? t("meeting.start") : meeting.hostId === state.me?.id ? t("meeting.yours") : t("meeting.of", { name: state.hostName(room) });
      this.showTip(text, prop, y - ROBOT_TIP_GAP);
      return;
    }
    if (this.hoverMusic && this.musicDevice) {
      this.showTip(t("music.card"), this.musicDevice, pieceImage(this.musicDevice).y - ROBOT_TIP_GAP);
      return;
    }
    if (this.hoverStats) {
      this.showTip(t("stats.card"), this.hoverStats, pieceImage(this.hoverStats).y - ROBOT_TIP_GAP);
      return;
    }
    this.tip.setVisible(false);
  }

  /** "Cutucar Fulano" anda junto com o mouse, colado na mão do cursor (#152); como ela, não muda de tamanho com o zoom. */
  private showNudgeTip(text: string, at: Point): void {
    this.tip.setVisible(false);
    if (this.nudgeTip.text !== text) this.nudgeTip.setText(text);
    const { worldView: view, zoom } = this.cameras.main;
    this.nudgeTip.setScale(1 / zoom);
    const { displayWidth: width, displayHeight: height } = this.nudgeTip;
    const { x, y, flipped } = besideHand(at, { width, height }, view, 1 / zoom);
    this.nudgeFlipped = flipped;
    // Num pixel inteiro da tela: cada ponto da letra cai num pixel, e ela sai lisa.
    const whole = (value: number, from: number) => from + Math.round((value - from) * zoom) / zoom;
    this.nudgeTip.setPosition(whole(x - width / 2, view.x), whole(y - height, view.y)).setVisible(true);
  }

  /** A dica com a base em `above`, sem sair da tela: sem espaço em cima, ela vai para baixo dos pés do robô ou da pessoa. */
  private showTip(text: string, target: Point, above: number): void {
    if (this.tip.text !== text) this.tip.setText(text);
    this.tip.setScale(this.labelSize);
    const view = this.cameras.main.worldView;
    const half = this.tip.displayWidth / 2;
    const x = Math.max(view.x + half, Math.min(target.x, view.right - half));
    const y = above - this.tip.displayHeight >= view.y ? above : target.y + ROBOT_TIP_GAP + this.tip.displayHeight;
    this.tip.setPosition(x, y).setVisible(true);
  }

  /** O seu avatar: teclas, caminhada automática, sentar, a posição para o servidor e a zona de mesa. */
  private updateMe(time: number, delta: number): void {
    const { state } = this.deps;
    const { map } = this;
    const keysOn = this.input.keyboard?.enabled === true;
    const pressed = (...keys: Phaser.Input.Keyboard.Key[]) => keysOn && keys.some((key) => key.isDown);
    const vx = (pressed(this.cursors.right, this.wasd.D) ? 1 : 0) - (pressed(this.cursors.left, this.wasd.A) ? 1 : 0);
    const vy = (pressed(this.cursors.down, this.wasd.S) ? 1 : 0) - (pressed(this.cursors.up, this.wasd.W) ? 1 : 0);
    // A caminhada automática: uma seta (com o teclado do jogo ligado) cancela; sem progresso, desiste (#62).
    let auto: Point | null = null;
    if (this.walk) {
      const tick = walkTick(this.walk, vx !== 0 || vy !== 0, { x: this.player.x, y: this.player.y }, time, SPEED);
      this.walk = tick.walk;
      if (tick.walk) auto = tick.velocity;
      else if (this.knockOnArrival !== null) {
        const room = this.knockOnArrival;
        this.knockOnArrival = null;
        // Uma seta no caminho, ou parar antes da porta, desiste de bater.
        if (vx === 0 && vy === 0 && state.isShut(room) && atDoorOf(map, room, this.player)) {
          const door = map.doors.find((candidate) => candidate.room === room);
          if (door) this.dir = this.player.y > door.zone.y ? "up" : "down";
          this.deps.onKnock(room);
        }
      } else if (this.wallOnArrival !== null) {
        const { room, open } = this.wallOnArrival;
        this.wallOnArrival = null;
        // Uma seta no caminho, ou ser barrado na porta, desiste de abrir.
        if (vx === 0 && vy === 0 && roomAt(map, this.player) === room) {
          this.dir = "up";
          open(room);
        }
      } else if (this.musicOnArrival) {
        this.musicOnArrival = false;
        // Uma seta no caminho desiste.
        if (vx === 0 && vy === 0 && this.musicDevice && inMusic(map, this.player, false)) {
          const { x, y } = this.musicDevice;
          this.dir = Math.abs(x - this.player.x) > Math.abs(y - this.player.y) ? (x < this.player.x ? "left" : "right") : y < this.player.y ? "up" : "down";
          this.deps.onMusic();
        }
      }
    }
    // Na porta de uma mesa fechada (#109): as teclas deslizam pela borda, e a caminhada automática termina ali.
    const at = { x: this.player.x, y: this.player.y };
    const here = { x: Math.round(at.x), y: Math.round(at.y) };
    const refuses = (to: Point) => this.refuses(here, to);
    const ahead = delta / 1000;
    const next = this.walk?.route[0];
    /** Para onde este quadro quer ir, antes de qualquer porta barrar. */
    let wanted = auto;
    if (auto && next) {
      const kept = keepOut(refuses, at, auto, Math.min(ahead, Math.hypot(next.x - at.x, next.y - at.y) / SPEED));
      if (kept !== auto) {
        this.walk = null;
        auto = null;
      }
    }
    const moving = vx !== 0 || vy !== 0 || auto !== null;
    this.moving = moving;
    if (moving) {
      // Andar traz a câmera de volta, e larga o mapa que estava sendo arrastado (#138).
      if (this.press?.dragging) this.press = null;
      if (this.away) this.moveAway(null);
      if (this.seat) this.standUp();
      this.stillSince = time;
      const dx = auto ? auto.x : vx;
      const dy = auto ? auto.y : vy;
      if (Math.abs(dx) >= Math.abs(dy)) this.dir = dx < 0 ? "left" : "right";
      else this.dir = dy < 0 ? "up" : "down";
    } else if (!this.seat && time - this.stillSince >= SIT_DELAY_MS) {
      this.trySit();
    }
    if (!this.seat) {
      let velocity = auto;
      if (!velocity) {
        const length = Math.hypot(vx, vy) || 1;
        wanted = { x: (vx / length) * SPEED, y: (vy / length) * SPEED };
        velocity = keepOut(refuses, at, wanted, ahead);
      }
      // Daqui, e não de `at`: quem acabou de levantar já saiu do assento.
      const to = slide({ x: this.player.x, y: this.player.y }, { x: velocity.x * ahead, y: velocity.y * ahead }, this.floor.solids);
      this.player.setPosition(to.x, to.y);
    }
    const towards = wanted && (wanted.x !== 0 || wanted.y !== 0) ? { x: Math.round(at.x + wanted.x * ahead), y: Math.round(at.y + wanted.y * ahead) } : null;
    this.bumpRoom(here, towards);
    this.player.setDepth(this.floor.depthAt(this.player, this.seat)).play(animKey(this.textureKey, poseOf(moving, this.dir, this.seat?.dir ?? null)), true);

    const position = { x: Math.round(this.player.x), y: Math.round(this.player.y) };
    this.deps.onMove({ ...position, dir: this.dir, moving });
    const zone = deskAt(this.map, position)?.id ?? null;
    if (zone !== this.zone) {
      this.zone = zone;
      // A sua plaquinha de foco muda de lugar (#177), e o seu passo não muda o estado do escritório.
      if (state.me && state.players.get(state.me.id)?.focus) this.syncDesks();
      this.deps.onZone(zone);
    }
    const room = roomAt(this.map, position);
    if (room !== this.room) {
      this.room = room;
      this.hintWall(room);
      this.deps.onRoom(room);
    }
    const knockable = state.features.includes(FEATURE_KNOCK) ? (map.rooms.find(({ id }) => state.isShut(id) && atDoorOf(map, id, position))?.id ?? null) : null;
    if (knockable !== this.knockable) {
      this.knockable = knockable;
      this.deps.onKnockable(knockable);
    }
  }

  /** Os outros: cada um anda pela própria trilha até o último ponto que o servidor mandou. */
  private updateRemotes(delta: number): void {
    const { state } = this.deps;
    const { map } = this;
    for (const [id, remote] of this.remotes) {
      const player = state.players.get(id);
      const at = player ? remote.track.step(delta, player.moving) : null;
      if (!at || !player) continue;
      // Anda enquanto o boneco se move na tela (#58). Parado no ponto exato de um assento = sentado (é para lá que quem senta vai).
      const seat = at.walking ? null : seatAt(map.seats, player);
      remote.sprite
        .setPosition(at.x, at.y)
        .setDepth(this.floor.depthAt(at, seat))
        .play(animKey(remote.textureKey, poseOf(at.walking, at.dir ?? player.dir, seat?.dir ?? null)), true);
      this.placeOnPixel(remote.sprite, remote.name);
      this.placeStatusDot(remote.statusDot, remote.name, player.status ?? "available", player.focus);
      this.placeVoiceMark(remote.voiceMark, remote.name, id);
      this.placeLiveBadge(remote.liveBadge, remote.name, remote.voiceMark, player.sharing);
      remote.sprite.setAlpha(this.alphaFor(player.status));
      const lift = this.placeFocusTag(remote.focusTag, remote.name, player);
      this.placeBubble(remote.bubble, id, state.typing.has(id), at.x, remote.name, lift);
    }
  }

  /** A plaquinha de quem está em foco, em cima do nome (#177); na própria mesa, ela fica na placa da mesa. Devolve quanto ela sobe. */
  private placeFocusTag(tag: FocusTag, name: Phaser.GameObjects.Text, player: PlayerInfo | undefined): number {
    const atDesk = [...this.deskFocus.keys()].some((deskId) => this.deps.state.desks.get(deskId)?.ownerId === player?.id);
    return tag.show(player?.focus && !atDesk ? focusTag(player.focus) : null, name.x, name.y - name.displayHeight, this.labelSize);
  }

  /** A bolha de uma pessoa acima do nome dela (e da plaquinha de foco, `lift`): a mensagem, os pontinhos ou nada (#57). */
  private placeBubble(view: BubbleView, playerId: number, typing: boolean, x: number, name: Phaser.GameObjects.Text, lift: number): void {
    const now = performance.now();
    const content = this.bubbles.content(playerId, typing, now);
    if (content === null) return view.hide();
    view.setPosition(x, name.y - name.displayHeight - lift, this.labelSize);
    view.show(content, now);
  }

  /** Parado perto de um assento livre: vai para o ponto do assento e senta. */
  private trySit(): void {
    const { state } = this.deps;
    const { map } = this;
    const at = { x: Math.round(this.player.x), y: Math.round(this.player.y) };
    const others = [...state.players.values()].filter((player) => player.id !== state.me?.id);
    // O assento de uma mesa fechada não puxa quem está do lado de fora (#109).
    const seat = nearestSeat(map.seats.filter((candidate) => !this.refuses(at, candidate)), at, others);
    if (!seat) return;
    this.seat = seat;
    this.standAt = at;
    this.dir = seat.dir;
    this.player.setPosition(seat.x, seat.y);
  }

  /** Levanta e volta para onde estava antes de sentar (fora de qualquer móvel). */
  private standUp(): void {
    const back = this.standAt ?? { x: this.player.x, y: this.player.y };
    this.seat = null;
    this.standAt = null;
    this.player.setPosition(back.x, back.y);
  }

  /** Contorno branco na mesa livre sob o ponteiro (#68), só num servidor que deixa trocar de mesa, na TV e no quadro da sala (#150) e no painel de números (#176); o cursor vira a mãozinha. */
  private updateDeskHighlight(time: number): void {
    const { state } = this.deps;
    const { map } = this;
    this.input.activePointer.updateWorldPoint(this.cameras.main);
    const at = this.draft ? null : this.hoverPoint();
    // Com alguém para cutucar sob o mouse (#110), o clique é dele: a mesa livre não se acende.
    this.hoverPr = this.prBadgeAt(at);
    const nudgeId = this.hoverPr ? null : this.nudgeTargetAt(at);
    if (nudgeId !== this.nudgeId) this.nudgeSince = time;
    this.nudgeId = nudgeId;
    const hand = nudgeId === null ? null : nudgeCursor(isPoking(time - this.nudgeSince, this.animated()), this.nudgeFlipped);
    this.knockDoor = !this.hoverPr && this.nudgeId === null ? this.knockDoorAt(at) : null;
    this.hoverBoard = !this.hoverPr && this.nudgeId === null && !this.knockDoor ? this.boardAt(at) : null;
    this.hoverTv = !this.hoverPr && this.nudgeId === null && !this.knockDoor && !this.hoverBoard ? this.meetingTvAt(at) : null;
    this.hoverMusic = !this.hoverPr && this.nudgeId === null && !this.knockDoor && !this.hoverBoard && !this.hoverTv && this.musicAt(at);
    this.hoverStats = !this.hoverPr && this.nudgeId === null && !this.knockDoor && !this.hoverBoard && !this.hoverTv && !this.hoverMusic ? this.statsAt(at) : null;
    const zone = at && !this.hoverPr && this.nudgeId === null && !this.knockDoor && !this.hoverBoard && !this.hoverTv && !this.hoverMusic && !this.hoverStats ? highlightedDesk(map, state.desks, at, state.features.includes(FEATURE_CLAIM_DESK)) : null;
    const target = zone ? `${zone.x},${zone.y},${zone.width},${zone.height}` : this.hoverPr ? "pr" : (hand ?? (this.knockDoor ? "porta" : this.hoverBoard ? "quadro" : this.hoverTv ? `tv ${this.hoverTv.room}` : this.hoverMusic ? "som" : this.hoverStats ? `números ${this.hoverStats.x},${this.hoverStats.y}` : ""));
    const key = this.press?.dragging ? "arraste" : this.draft ? this.pieceCursor(this.draft) : target;
    if (key === this.highlightKey) return;
    this.highlightKey = key;
    this.deskHighlight.clear();
    this.input.setDefaultCursor(key === "arraste" ? "grabbing" : key === "peça" ? "grab" : key === hand ? hand : key ? "pointer" : "default");
    const wallPiece = this.hoverTv?.prop ?? this.hoverStats;
    const onWall = wallPiece ? pieceImage(wallPiece) : this.hoverBoard?.zone;
    if (onWall && key === target) {
      const { x, y, width, height } = onWall;
      this.deskHighlight.lineStyle(2, 0xffffff, 1).strokeRect(x - 1, y - 1, width + 2, height + 2);
    }
    if (!zone) return;
    this.deskHighlight.fillStyle(0xffffff, 0.2).fillRect(zone.x, zone.y, zone.width, zone.height);
    this.deskHighlight.lineStyle(2, 0xffffff, 1).strokeRect(zone.x + 1, zone.y + 1, zone.width - 2, zone.height - 2);
  }

  private pieceCursor(draft: Draft): "arraste" | "peça" | "" {
    if (draft.held?.following) return "arraste";
    const at = this.hoverPoint();
    return at && (this.draftPieceAt(draft, at) !== null || (draft.held?.problem && this.onPiece(draft.held.piece, at))) ? "peça" : "";
  }

  /**
   * Entra ou sai do modo de escolher a mesa (#68). Escolhendo, a pessoa ainda não está no escritório: o próprio personagem,
   * o nome e a bolinha somem, e a câmera mostra o mapa inteiro. Ao entrar, o personagem aparece onde o servidor o pôs.
   */
  private syncChoosing(): void {
    const { state } = this.deps;
    if (state.choosing === this.choosingShown) return;
    this.choosingShown = state.choosing;
    const visible = !state.choosing;
    this.player.setVisible(visible);
    this.nameTag.setVisible(visible);
    this.myStatusDot.setVisible(visible);
    if (visible) {
      // Uma caminhada pedida antes de entrar não vale: o personagem começa parado onde o servidor o pôs.
      this.walk = null;
      const mine = state.me ? state.players.get(state.me.id) : undefined;
      if (mine) {
        const at = this.settled(mine);
        this.player.setPosition(at.x, at.y);
      }
      this.moveAway(null);
    }
  }

  private animated(): boolean {
    return !document.documentElement.classList.contains("sem-animacao");
  }

  /** O ponto do mapa sob o mouse; null com ele fora do jogo ou arrastando o mapa. */
  private hoverPoint(): Point | null {
    const { worldX, worldY } = this.input.activePointer;
    return this.pointerInside && !this.press?.dragging ? { x: worldX, y: worldY } : null;
  }

  /** O que o clique neste ponto do mapa faz: cutucar, bater na porta, abrir o quadro, mostrar a música ou os números, ou deixar a página ver se é numa mesa. */
  private clickAt(at: Point): () => void {
    // A plaquinha do PR fica por cima de tudo na mesa: o clique nela é só dela.
    const pr = this.prBadgeAt(at)?.pr;
    if (pr) return () => this.deps.onPrClick(pr);
    const target = this.nudgeTargetAt(at);
    const door = this.knockDoorAt(at);
    const board = this.boardAt(at);
    if (target !== null) {
      return () => {
        // A mão cutuca na hora do clique.
        this.nudgeSince = this.time.now;
        this.deps.onPersonClick(target);
      };
    }
    if (door) return () => this.deps.onDoorClick(door.id);
    if (board) return () => this.clickWall(board.room, () => this.deps.onBoardClick(board.id));
    const tv = this.meetingTvAt(at);
    if (tv) return () => this.clickWall(tv.room, () => this.deps.onTvClick(tv.room));
    if (this.musicAt(at)) return () => this.deps.onMusicClick();
    const stats = this.statsAt(at);
    return stats ? () => this.deps.onStatsClick({ x: stats.x, y: stats.y }) : () => this.deps.onDeskClick(at);
  }

  /** O mapa vai junto com o mouse (#138). Andando, não: a câmera é do avatar. */
  private drag(pointer: Phaser.Input.Pointer): void {
    const press = this.press;
    if (!press || this.choosingShown) return;
    // O botão foi solto onde o app não viu (a janela perdeu a vez no meio do arraste).
    if ((pointer.event as MouseEvent).buttons === 0) {
      this.press = null;
      if (press.grab && press.dragging) this.draft?.drop();
      return;
    }
    if (!press.dragging) {
      if (this.moving || Math.hypot(pointer.x - press.x, pointer.y - press.y) <= DRAG_PX) return;
      press.dragging = true;
    }
    if (press.grab) return;
    const from = this.away ?? this.focus();
    this.moveAway({ x: from.x - (pointer.x - press.x) / this.zoom, y: from.y - (pointer.y - press.y) / this.zoom });
    press.x = pointer.x;
    press.y = pointer.y;
  }

  private onZoomKey(key: string): void {
    const action = this.choosingShown ? null : zoomKey(key);
    if (action === "reset") this.resetView();
    else if (action !== null) {
      this.zoomTo(keyZoom(this.targetZoom, action === "in" ? 1 : -1), this.middle());
      this.setZoom(this.targetZoom);
    }
  }

  /** Volta ao tamanho normal e ao avatar (#138). */
  private resetView(): void {
    this.press = null;
    this.away = null;
    this.zoom = this.targetZoom = NORMAL_ZOOM;
    this.deps.onView(NORMAL_ZOOM);
  }

  private zoomTo(target: number, at: Point): void {
    this.zoomAt = at;
    if (target === this.targetZoom) return;
    this.targetZoom = target;
    this.deps.onView(target);
  }

  private setZoom(zoom: number): void {
    // Solta, a câmera guarda o ponto sob o mouse; seguindo o avatar, o meio é ele.
    if (this.away) {
      const middle = this.middle();
      const grown = 1 / this.zoom - 1 / zoom;
      this.away = { x: this.away.x + (this.zoomAt.x - middle.x) * grown, y: this.away.y + (this.zoomAt.y - middle.y) * grown };
    }
    this.zoom = zoom;
  }

  private moveAway(away: Point | null): void {
    const changed = (away === null) !== (this.away === null);
    this.away = away;
    if (changed) this.deps.onView(this.targetZoom);
  }

  /** O meio do que o painel do terminal deixa à vista, na tela. */
  private middle(): Point {
    return { x: (this.scale.width - panelInset(this.scale.width, this.panelOpen)) / 2, y: this.scale.height / 2 };
  }

  /** O ponto do mapa que está nesse meio. */
  private focus(): Point {
    const { x, y } = this.cameras.main.worldView;
    const middle = this.middle();
    return { x: x + middle.x / this.zoom, y: y + middle.y / this.zoom };
  }

  /** A cada quadro, depois de tudo andar: a janela, o painel e o zoom mudam a qualquer hora. */
  private placeCamera(): void {
    const { map } = this;
    const camera = this.cameras.main;
    this.setLabelSize(this.choosingShown ? 1 : labelScale(this.zoom));
    if (this.choosingShown) {
      const { zoom, center } = chooseView(map, this.scale);
      camera.setZoom(zoom).centerOn(center.x, center.y);
      this.setSmooth(zoom);
      return;
    }
    this.setSmooth(this.zoom);
    const inset = panelInset(this.scale.width, this.panelOpen);
    const corner = cameraCorner({ width: map.widthPx, height: map.heightPx }, this.scale, inset, this.zoom, this.away ?? { x: this.snap(this.player.x), y: this.snap(this.player.y) });
    // Arrastar além do limite não acumula: voltando o mouse, o mapa volta na hora.
    if (this.away) this.away = { x: corner.x + (this.scale.width - inset) / 2 / this.zoom, y: corner.y + this.scale.height / 2 / this.zoom };
    camera.setZoom(this.zoom).centerOn(this.snap(corner.x) + this.scale.width / 2 / this.zoom, this.snap(corner.y) + this.scale.height / 2 / this.zoom);
  }

  /**
   * O ponto do mapa mais perto que cai num pixel inteiro da tela: a arte não borra parada, e o boneco e o chão não tremem um contra o
   * outro. No meio do deslize do zoom, o encaixe é que faria tremer.
   */
  private snap(at: number): number {
    return this.zoom === this.targetZoom ? Math.round(at * this.zoom) / this.zoom : at;
  }

  /** Desenha a pessoa e o nome dela num pixel inteiro, sem mexer em onde ela está. */
  private placeOnPixel(person: Phaser.GameObjects.Sprite, name: Phaser.GameObjects.Text): void {
    const x = this.snap(person.x);
    const y = this.snap(person.y);
    person.setDisplayOrigin(PERSON_FRAME / 2 + person.x - x, FOOT_Y + person.y - y);
    name.setScale(this.labelSize).setPosition(x, y - (this.nameHeights.get(person.texture.key) ?? nameAboveFeet(FOOT_Y)));
  }

  /**
   * Num zoom quebrado, um pixel da arte não cabe num número inteiro de pixels da tela: o modo suave o mantém quadrado e do tamanho dos
   * outros, e só amacia a borda. Num zoom inteiro ele não faz falta, e pesa sem placa de vídeo. Sem WebGL ele não existe: ali, ligá-lo
   * só borraria a arte.
   */
  private setSmooth(zoom: number): void {
    const smooth = !Number.isInteger(zoom) && !this.plainCanvas();
    if (smooth === this.smooth) return;
    this.smooth = smooth;
    for (const key of this.pixelArt) this.smoothen(key);
  }

  /** O computador não tem WebGL (comum no Linux sem placa de vídeo), e o Phaser desenha num canvas comum. */
  private plainCanvas(): boolean {
    return this.game.renderer.type === Phaser.CANVAS;
  }

  private smoothen(key: string): void {
    const texture = this.textures.get(key);
    texture.setSmoothPixelArt(this.smooth);
    if (!this.smooth) texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }

  private setLabelSize(size: number): void {
    if (size === this.labelSize) return;
    this.labelSize = size;
    for (const place of this.deskLabels) place();
  }

  /** Um conjunto que cresce a partir de um ponto só: de longe, o nome da mesa e a placa dela não se desencontram. */
  private labelGroup(at: Point, parts: Phaser.GameObjects.GameObject[]): Phaser.GameObjects.Container {
    return this.add.container(at.x, at.y, parts).setDepth(SMALL_TEXT_DEPTH).setScale(this.labelSize);
  }

  private deskLabel(at: Point, parts: Phaser.GameObjects.GameObject[]): void {
    const group = this.labelGroup(at, parts);
    this.deskObjects.push(group);
    this.deskLabels.push(() => group.setScale(this.labelSize));
  }

  /** Os pixels de uma peça carregada, lidos do canvas uma vez. */
  private partRgba(file: string): Rgba {
    let rgba = this.partPixels.get(file);
    if (!rgba) {
      // Uma peça que não carregou cai na textura "faltando" do Phaser, como antes.
      const source = this.partImages.get(file) ?? (this.textures.get(PART_PREFIX + file).getSourceImage() as HTMLImageElement);
      const canvas = document.createElement("canvas");
      canvas.width = source.width;
      canvas.height = source.height;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(source, 0, 0);
      const { width, height, data } = context.getImageData(0, 0, canvas.width, canvas.height);
      rgba = { width, height, data };
      this.partPixels.set(file, rgba);
    }
    return rgba;
  }

  /** Uma folha montada, num canvas. */
  private sheetCanvas(sheet: Rgba): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = sheet.width;
    canvas.height = sheet.height;
    const context = canvas.getContext("2d")!;
    const image = context.createImageData(sheet.width, sheet.height);
    image.data.set(sheet.data);
    context.putImageData(image, 0, 0);
    return canvas;
  }

  /** Registra a folha como textura recortada em quadros de 64x64 (numerados linha a linha) e cria as animações das 12 poses. */
  private registerPerson(key: string, sheet: Rgba): void {
    this.nameHeights.set(key, nameAboveFeet(sheetTop(sheet)));
    const texture = this.textures.addCanvas(key, this.sheetCanvas(sheet))!;
    this.pixelArt.add(key);
    this.smoothen(key);
    const columns = sheet.width / PERSON_FRAME;
    const rows = sheet.height / PERSON_FRAME;
    for (let frame = 0; frame < columns * rows; frame++) {
      texture.add(frame, 0, (frame % columns) * PERSON_FRAME, Math.floor(frame / columns) * PERSON_FRAME, PERSON_FRAME, PERSON_FRAME);
    }
    for (const dir of DIRECTIONS) {
      for (const kind of POSES) {
        const pose = { kind, dir };
        this.anims.create({
          key: animKey(key, pose),
          frames: this.anims.generateFrameNumbers(key, { frames: poseFrames(pose) }),
          frameRate: kind === "walk" ? 12 : 3,
          repeat: -1,
        });
      }
    }
  }

  /** Tira do jogo a folha e as 12 animações dela (ninguém mais usa essa aparência). */
  private unregisterPerson(key: string): void {
    for (const dir of DIRECTIONS) {
      for (const kind of POSES) this.anims.remove(animKey(key, { kind, dir }));
    }
    this.pixelArt.delete(key);
    this.nameHeights.delete(key);
    this.textures.remove(key);
  }

  /** Troca a folha de um sprite: monta (ou reaproveita) a da nova aparência, põe no sprite e só então solta a antiga. A pose volta no próximo update. */
  private swapTexture(sprite: Phaser.GameObjects.Sprite, from: string, appearance: Appearance): string {
    const to = this.people.acquire(appearance);
    if (to === from) {
      this.people.release(from);
      return from;
    }
    sprite.anims.stop();
    sprite.setTexture(to, 0);
    this.people.release(from);
    return to;
  }

  /** O `appearanceKey` que a cena mostra para a pessoa com esse nome (só para o E2E). */
  private appearanceKeyOf(name: string): string | null {
    const strip = (key: string) => key.slice(PERSON_TEXTURE_PREFIX.length);
    if (this.deps.state.me?.name === name) return strip(this.textureKey);
    for (const remote of this.remotes.values()) {
      if (remote.name.text === name) return strip(remote.textureKey);
    }
    return null;
  }

  /** Onde a cena desenha a pessoa com esse nome (só para o E2E). */
  private positionOf(name: string): Point | null {
    if (this.deps.state.me?.name === name) return { x: this.player.x, y: this.player.y };
    for (const remote of this.remotes.values()) {
      if (remote.name.text === name) return { x: remote.sprite.x, y: remote.sprite.y };
    }
    return null;
  }

  /** O selo de cada IA: o logo oficial no centro de um círculo da cor do post-it dela. */
  private createAiBadges(): void {
    for (const ai of AiId.options) {
      const { path, color, paper } = AI_LOGOS[ai];
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = AI_BADGE_PX;
      const context = canvas.getContext("2d")!;
      const middle = AI_BADGE_PX / 2;
      context.beginPath();
      context.arc(middle, middle, middle - 2, 0, Math.PI * 2);
      context.fillStyle = paper;
      context.fill();
      context.lineWidth = 3;
      context.strokeStyle = "#14161b";
      context.stroke();
      // O logo tem 24 x 24 e ocupa 60% do círculo.
      const scale = (AI_BADGE_PX * 0.6) / 24;
      context.translate(middle - 12 * scale, middle - 12 * scale);
      context.scale(scale, scale);
      context.fillStyle = color;
      context.fill(new Path2D(path));
      // O jogo é em pixel art; o selo, não: suavizado, o logo continua legível reduzido.
      this.textures.addCanvas(aiBadgeKey(ai), canvas)!.setFilter(Phaser.Textures.FilterMode.LINEAR);
    }
  }

  /** As marcas da voz (#89): o mesmo desenho dos botões, num círculo; verde falando, escuro e cortado mutado. */
  private createVoiceMarks(): void {
    for (const mark of ["speaking", "muted", "deaf"] as const) {
      if (this.textures.exists(voiceMarkKey(mark))) continue;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = AI_BADGE_PX;
      const context = canvas.getContext("2d")!;
      const middle = AI_BADGE_PX / 2;
      context.beginPath();
      context.arc(middle, middle, middle - 2, 0, Math.PI * 2);
      context.fillStyle = mark === "speaking" ? "#38d973" : "#2a2f31";
      context.fill();
      context.lineWidth = 3;
      context.strokeStyle = "#14161b";
      context.stroke();
      const scale = (AI_BADGE_PX * 0.68) / 24;
      context.translate(middle - 12 * scale, middle - 12 * scale);
      context.scale(scale, scale);
      context.fillStyle = mark === "speaking" ? "#14161b" : "#ff8a80";
      for (const path of ICON_PATHS[mark]) context.fill(new Path2D(path));
      this.textures.addCanvas(voiceMarkKey(mark), canvas)!.setFilter(Phaser.Textures.FilterMode.LINEAR);
    }
  }

  private createAnimations(): void {
    for (const color of ROBOT_COLORS) {
      const key = robotTextureKey(color);
      this.anims.create({ key: robotWorkingAnim(key), frames: this.anims.generateFrameNumbers(key, { frames: [0, 1] }), frameRate: 3, repeat: -1 });
    }
  }

  /** Desenha as camadas do Tiled; devolve as que bloqueiam a passagem (propriedade `collides`) e o retângulo de cada tile delas. */
  private createTilemap(): void {
    this.cache.tilemap.add(MAP_KEY, { format: Phaser.Tilemaps.Formats.TILED_JSON, data: this.deps.tiledJson });
    const tilemap = this.make.tilemap({ key: MAP_KEY });
    const tileset = tilemap.addTilesetImage(tilemap.tilesets[0]!.name, TILES_KEY);
    for (const layerData of tilemap.layers) {
      if (tileset) tilemap.createLayer(layerData.name, tileset, 0, 0);
    }
  }

  /** Os móveis que ficam com a planta. */
  private createProps(): void {
    for (const prop of this.map.props) {
      if (isLoose(this.map, prop)) continue;
      const image = this.addProp(prop);
      if (image) this.propImages.set(prop, image);
    }
    this.tvs = meetingTvs(this.map).flatMap((tv) => {
      const image = this.propImages.get(tv.prop);
      return image ? [{ ...tv, image }] : [];
    });
  }

  private addProp(prop: MapProp): Phaser.GameObjects.Image | null {
    if (!this.ensurePropFrame(prop.sprite)) {
      console.warn(`mapa: móvel sem imagem no atlas: ${prop.sprite}`);
      return null;
    }
    const origin = propOrigin(propDef(prop.sprite)!);
    return this.add.image(prop.x, prop.y, PROPS_KEY, prop.sprite).setDisplayOrigin(origin.x, origin.y).setDepth(pieceDepth(prop));
  }

  /** Põe no mapa a decoração de agora (#127): as peças, os assentos delas e o que barra a passagem. */
  private placeDecor(): void {
    const { decor } = this.deps.state;
    this.decorShown = decor;
    this.map = withDecor(this.deps.map, decor.pieces);
    this.musicDevice = musicPieceOf(this.map);
    this.statsPieces = this.map.props.filter((prop) => isStatsPiece(prop.sprite));
    this.floor = new Floor(this.map);
    this.drawPieces();
  }

  /** As peças de todos ou, para quem decora, as do rascunho. Só mexe nas que mudaram: isto roda enquanto a pessoa arrasta uma. */
  private drawPieces(): void {
    const pieces = new Set<MapProp>(this.draft ? this.draft.shown : this.map.props.filter((prop) => isLoose(this.map, prop)));
    for (const [piece, image] of this.pieceImages) {
      if (pieces.has(piece)) continue;
      image.destroy();
      this.pieceImages.delete(piece);
    }
    for (const piece of pieces) {
      if (this.pieceImages.has(piece)) continue;
      const image = this.addProp(piece);
      if (image) this.pieceImages.set(piece, image);
    }
  }

  /** Começa a decorar com este rascunho (#127), ou volta ao escritório de todos (null). `trayHeight`: o que a tela de decorar cobre embaixo. */
  decorate(draft: Draft | null, trayHeight = 0): void {
    this.trayHeight = trayHeight;
    if (!this.ready || draft === this.draft) return;
    this.offDraft?.();
    this.draft = draft;
    this.press = null;
    this.stopWalk();
    const draw = () => {
      this.drawPieces();
      this.drawHeld();
    };
    this.offDraft = draft?.subscribe(draw) ?? null;
    if (!draft) this.moveAway(null);
    draw();
  }

  private drawHeld(): void {
    this.heldImage?.destroy();
    this.heldImage = null;
    this.heldMark.clear();
    const held = this.draft?.held;
    if (!held) return;
    const { piece, problem } = held;
    this.heldImage = this.addProp(piece);
    // Sem placa de vídeo o Phaser não pinta a imagem: a transparência mostra a recusa do mesmo jeito.
    if (problem) this.heldImage?.setTint(HELD_TINT).setAlpha(0.65);
    const place = propDef(piece.sprite)?.place;
    const { x, y, width, height } = place === "floor" ? pieceFoot(piece) : pieceImage(piece);
    const color = problem ? HELD_REFUSED : HELD_FITS;
    // A marca fica por cima do tapete: cabendo, só o contorno, para a cor dele não mudar.
    if (problem || place !== "rug") this.heldMark.fillStyle(color, 0.35).fillRect(x, y, width, height);
    this.heldMark.lineStyle(1.5, color, 1).strokeRect(x - 1, y - 1, width + 2, height + 2);
  }

  /** Movida pelas setas, a peça não some atrás da borda da tela nem da bandeja. */
  revealHeld(): void {
    const piece = this.draft?.held?.piece;
    if (!piece) return;
    const { x, y, right, bottom } = this.cameras.main.worldView;
    const image = pieceImage(piece);
    if (image.x < x || image.y < y || image.x + image.width > right || image.y + image.height > bottom - this.trayHeight / this.zoom) this.moveAway({ x: piece.x, y: piece.y + this.trayHeight / 2 / this.zoom });
  }

  /** Onde uma peça escolhida na bandeja aparece antes de o mouse chegar ao mapa: no meio do que se vê. */
  decorSpot(): Point {
    const { centerX, y, height } = this.cameras.main.worldView;
    return { x: centerX, y: y + (height - this.trayHeight / this.zoom) / 2 };
  }

  /** O retângulo da peça na mão em coordenadas da página, para a barra dela ficar ao lado. */
  heldRect(): PageRect | null {
    const held = this.draft?.held;
    return held ? this.pageRect(held.piece) : null;
  }

  private pageRect(piece: DecorPiece): PageRect {
    const image = pieceImage(piece);
    const a = this.toPage(image.x, image.y);
    const b = this.toPage(image.x + image.width, image.y + image.height);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }

  /** O botão apertado enquanto decora: pega a peça que está ali, coloca a que veio da bandeja ou, no vazio, solta a escolha. */
  private pressPiece(draft: Draft, at: Point): { click: () => void; grab?: Point } {
    if (draft.held?.following) return { click: () => void draft.drop() };
    const waiting = draft.held?.problem ? draft.held.piece : null;
    if (!waiting || !this.onPiece(waiting, at)) {
      const index = this.draftPieceAt(draft, at);
      if (index === null) return { click: () => draft.release() };
      if (index !== draft.held?.slot) draft.pick(index);
    }
    const { piece } = draft.held!;
    return { click: () => {}, grab: { x: at.x - piece.x, y: at.y - piece.y } };
  }

  /** A peça do rascunho neste ponto. A seta em cima do aparelho de som vale como ele. */
  private draftPieceAt(draft: Draft, at: Point): number | null {
    return draft.devices.find((index) => onArrow(draft.pieces[index]!, at, this.labelSize)) ?? draft.at(at, this.opaque);
  }

  /** Em Decorar, uma seta flutua em cima do aparelho de som: ele não está na bandeja, e sem ela nada diz que dá para trocá-lo. */
  private updateSwapArrow(time: number): void {
    const { draft, labelSize: size } = this;
    const tips = draft ? draft.devices.map((index) => arrowTip(draft.pieces[index]!)) : [];
    this.swapArrow.y = this.animated() ? -arrowBob(time) * size : 0;
    const key = tips.length === 0 ? "" : `${size};${tips.map(({ x, y }) => `${x},${y}`).join(";")}`;
    if (key === this.swapArrowKey) return;
    this.swapArrowKey = key;
    this.swapArrow.clear();
    for (const { x, y } of tips) {
      // O contorno primeiro, e a cor por cima.
      for (const [color, edge] of [[ARROW_EDGE, 1], [ARROW_COLOR, 0]] as const) {
        this.swapArrow.fillStyle(color, 1);
        ARROW_ROWS.forEach((width, row) => this.swapArrow.fillRect(x - (width / 2 + edge) * size, y - (row + 2 + edge) * size, (width + 2 * edge) * size, (1 + 2 * edge) * size));
      }
    }
  }

  private onPiece(piece: DecorPiece, at: Point): boolean {
    const { x, y, width, height } = pieceImage(piece);
    return at.x >= x && at.y >= y && at.x < x + width && at.y < y + height;
  }

  /** Este pixel do desenho aparece? */
  private readonly opaque = (sprite: string, x: number, y: number): boolean => this.ensurePropFrame(sprite) && (this.textures.getPixelAlpha(x, y, PROPS_KEY, sprite) ?? 0) > 0;

  /** A peça na mão vai com o mouse: a arrastada, por onde foi pega; a da bandeja, pelo meio dela. */
  private carry(pointer: Phaser.Input.Pointer): void {
    const { draft, press } = this;
    if (!draft?.held) return;
    pointer.updateWorldPoint(this.cameras.main);
    const { worldX: x, worldY: y } = pointer;
    if (press?.grab) {
      if (press.dragging) draft.moveTo({ x: x - press.grab.x, y: y - press.grab.y });
    } else if (draft.held.following && !press?.dragging) draft.moveTo({ x, y: y + pieceImage(draft.held.piece).height / 2 });
  }

  /** Os móveis mudaram com a pessoa no escritório: quem estava no lugar de um vai para o chão livre mais perto, e quem ia andando refaz o caminho. */
  private syncDecor(): void {
    const { decor } = this.deps.state;
    if (decor === this.decorShown || JSON.stringify(decor) === JSON.stringify(this.decorShown)) return;
    this.placeDecor();
    if (this.choosingShown) return;
    const before = { x: this.player.x, y: this.player.y };
    const goal = this.walk?.route.at(-1);
    const { at, seat, standAt } = resettle(this.floor, { at: before, seat: this.seat, standAt: this.standAt }, (to) => this.refuses(before, to));
    this.seat = seat;
    this.standAt = standAt;
    if (seat) this.dir = seat.dir;
    if (at !== before) {
      this.player.setPosition(at.x, at.y);
      // Com a janela fora da tela o jogo não roda: a posição nova vai já.
      this.deps.onMove({ x: Math.round(at.x), y: Math.round(at.y), dir: this.dir, moving: false });
    }
    if (goal) this.rewalk(goal);
  }

  /** Continua a caminhada automática até o mesmo lugar, ou o chão livre mais perto dele. */
  private rewalk(goal: Point): void {
    const { knockOnArrival, wallOnArrival, musicOnArrival } = this;
    this.syncClosedDesks({ x: this.player.x, y: this.player.y });
    const target = this.floor.grid.nearestFree(goal);
    if (!target || !this.walkTo(target)) return this.stopWalk();
    this.knockOnArrival = knockOnArrival;
    this.wallOnArrival = wallOnArrival;
    this.musicOnArrival = musicOnArrival;
  }

  /** Um lugar do servidor em que a pessoa vai aparecer: ali mesmo, ou no chão livre mais perto se um móvel novo o ocupa. */
  private settled(at: Point): Point {
    return this.floor.settle(at, (to) => this.refuses(at, to));
  }

  /** Um quadro do atlas de móveis, registrado na primeira vez em que aparece; false se o atlas não o tem. */
  private ensurePropFrame(sprite: string): boolean {
    const def = propDef(sprite);
    if (!def) return false;
    const texture = this.textures.get(PROPS_KEY);
    if (!texture.has(sprite)) texture.add(sprite, 0, def.x, def.y, def.w, def.h);
    return true;
  }

  /**
   * Cada mesa com o estilo do dono (#63): a cor da mesa e do notebook trocam o quadro do móvel, e a planta e o enfeite vão em
   * cima dela. Sem estilo (ou num mapa sem móvel de mesa na zona), fica como no mapa. O que vai em cima entra em `deskObjects` e é
   * refeito junto com o resto das mesas.
   */
  private applyDeskStyles(): void {
    const { state } = this.deps;
    const { map } = this;
    for (const desk of map.desks) {
      const prop = deskPropOf(map, desk.id);
      const image = prop ? this.propImages.get(prop) : undefined;
      if (!prop || !image) continue;
      const sprites = deskSprites(parseDeskStyle(state.desks.get(desk.id)?.style), prop.sprite);
      const deskSprite = this.ensurePropFrame(sprites.desk) ? sprites.desk : prop.sprite;
      if (image.frame.name !== deskSprite) {
        const origin = propOrigin(propDef(deskSprite)!);
        image.setFrame(deskSprite).setDisplayOrigin(origin.x, origin.y);
      }
      for (const { sprite, offset } of sprites.things) {
        if (!this.ensurePropFrame(sprite)) continue;
        const origin = propOrigin(propDef(sprite)!);
        this.deskObjects.push(this.add.image(prop.x + offset.x, prop.y + offset.y, PROPS_KEY, sprite).setDisplayOrigin(origin.x, origin.y).setDepth(image.depth + 0.1)); // logo acima da mesa, e não do chão atrás dela
      }
    }
  }

  /** Acompanha o estado: a sua aparência, outros jogadores, mesas e robôs. */
  private sync(): void {
    this.syncChoosing();
    this.syncDecor();
    this.syncMe();
    this.syncRemotes();
    this.syncDesks();
  }

  private syncDesks(): void {
    const { state } = this.deps;
    const { map } = this;
    // Só redesenha quando agentes ou mesas mudam (o estado também muda a cada passo dos outros jogadores).
    // O idioma entra na assinatura: trocar de idioma redesenha "livre" e "fechada".
    const notes = deskNotes(state);
    // A sua posição arredondada, como em `update`: na borda da mesa, as duas contas têm de dar a mesma resposta (#177).
    const here = { x: Math.round(this.player.x), y: Math.round(this.player.y) };
    const focus = focusAtDesks(state, map, (player) => (player.id === state.me?.id ? here : player));
    const signature = JSON.stringify([lang(), [...state.desks.values()], [...state.agents.values()], [...state.attention], [...state.prs], [...notes], [...focus]]);
    if (signature === this.deskSignature) return;
    this.deskSignature = signature;
    for (const object of this.deskObjects) object.destroy();
    this.deskObjects = [];
    this.deskLabels = [];
    this.robotSprites = [];
    this.prBadges = [];
    this.shownNotes = notes;
    this.deskFocus = focus;

    this.applyDeskStyles();

    for (const view of layoutDesks(map, state.desks, state.agents.values())) {
      const name = this.smallText(0, 0, view.ownerName ?? t("map.free"), view.ownerName ? "#e6e8ec" : "#9aa3b2");
      const focused = focus.get(view.deskId);
      const signY = plateStack(null).sign;
      const sign = focused ? signParts(this, signY, focusTag(focused), FOCUS_SIGN_COLOR) : view.closed ? signParts(this, signY, t("map.closed"), CLOSED_SIGN_COLOR) : null;
      const stack = plateStack(sign?.height ?? null);
      this.deskLabel(view.plate, [name, ...(sign?.parts ?? [])]);
      const note = notes.get(view.deskId);
      const paper = note === undefined ? null : this.notePaper(view.plate, stack.top, note);
      const badges: { at: Point; image: Phaser.GameObjects.Image }[] = [];
      for (const { agent, at } of view.robots) {
        const look = robotLook(agent, state.attention.get(agent.id) ?? null, view.robotStyle);
        const robot = this.add
          .sprite(at.x, at.y, look.texture, 0)
          .setDisplayOrigin(ROBOT_SIZE.width / 2, ROBOT_SIZE.height)
          .setAlpha(look.alpha)
          .setDepth(SPRITE_DEPTH + at.y);
        let accessorySprite: Phaser.GameObjects.Sprite | null = null;
        if (look.accessory) {
          accessorySprite = this.add
            .sprite(at.x, at.y, look.accessory, 0)
            .setDisplayOrigin(ROBOT_SIZE.width / 2, ROBOT_SIZE.height)
            .setAlpha(look.accessoryAlpha)
            .setDepth(SPRITE_DEPTH + at.y + 0.1);
          // O acessório acompanha exatamente o quadro da animação do robô, sem desalinhar nem tremer (#75).
          const overlay = accessorySprite;
          robot.on(Phaser.Animations.Events.ANIMATION_UPDATE, (_anim: Phaser.Animations.Animation, frame: Phaser.Animations.AnimationFrame) => {
            if (overlay.active) overlay.setFrame(frame.textureFrame);
          });
          this.deskObjects.push(accessorySprite);
        }
        if (agent.connected && agent.status === "working") robot.play(robotWorkingAnim(look.texture));
        const ai = aiOf(agent);
        this.robotSprites.push({ agent, ownerName: view.ownerName, ai, robot, accessory: accessorySprite });
        const dot = this.add
          .graphics()
          .fillStyle(look.dot, 1)
          .fillCircle(at.x + 11, at.y - ROBOT_SIZE.height + 3, 2.5)
          .setDepth(SMALL_TEXT_DEPTH);
        // Do lado oposto ao ponto de estado: de quem olha o mapa, qual IA é esse robô (#9).
        const badge = this.add
          .image(at.x - 11, at.y - ROBOT_SIZE.height + 3, aiBadgeKey(ai))
          .setDisplaySize(AI_BADGE_SIZE, AI_BADGE_SIZE)
          .setAlpha(look.alpha)
          .setDepth(SMALL_TEXT_DEPTH);
        this.deskObjects.push(robot, dot, badge);
        const above: Phaser.GameObjects.GameObject[] = [this.smallText(0, -1, agent.label.slice(0, 14), "#e6e8ec")];
        if (look.note) this.deskLabel(at, [this.smallText(0, 9, look.note, "#f4b41b")]);
        // O PR do agente (#120): em cima do rótulo; o "!" vai para a esquerda dele, onde não cobre outro robô nem o nome do dono.
        const pr = state.prOf(agent);
        let alertAt = { x: 0, y: -LABEL_HEIGHT };
        if (pr) {
          const image = prBadge(this, 0, -LABEL_HEIGHT, pr);
          this.prBadges.push({ agent, pr, image });
          badges.push({ at: { x: at.x, y: at.y - ROBOT_SIZE.height }, image });
          above.push(image);
          alertAt = { x: -image.displayWidth / 2 - 4, y: -2 };
        }
        // O aviso (#72): um "!" amarelo acima do rótulo, para o dono ver de longe.
        if (look.alert) {
          above.push(this.add.text(alertAt.x, alertAt.y, "!", { fontFamily: "monospace", fontSize: "14px", fontStyle: "bold", color: "#f4b41b", resolution: 4, ...OUTLINE }).setOrigin(0.5, 1));
        }
        this.deskLabel({ x: at.x, y: at.y - ROBOT_SIZE.height }, above);
      }
      if (badges.length > 0) {
        // De longe os nomes crescem, e o do dono da mesa alcança a plaquinha do PR (#120): ela sobe para cima dele.
        const place = () => {
          const size = this.labelSize;
          const half = (Math.max(name.width, sign?.width ?? 0) / 2) * size;
          const taken = [{ left: view.plate.x - half, right: view.plate.x + half, top: view.plate.y + stack.top * size, bottom: view.plate.y - PLATE_FOOT * size }];
          if (paper) taken.push(paper());
          for (const { at, image } of badges) {
            const reach = (image.displayWidth / 2) * size;
            const bottom = at.y - LABEL_HEIGHT * size;
            const box = liftClear({ left: at.x - reach, right: at.x + reach, top: bottom - image.displayHeight * size, bottom }, taken);
            image.y = -LABEL_HEIGHT - (bottom - box.bottom) / size;
            taken.push(box);
          }
        };
        place();
        this.deskLabels.push(place);
      }
      if (view.extra > 0) this.deskLabel(view.extraAt, [this.smallText(0, 0, `+${view.extra}`, "#f4b41b")]);
    }
  }

  /** O servidor ecoa a sua aparência (playerAppearance) como a de qualquer um: o seu sprite troca também. */
  private syncMe(): void {
    const { state } = this.deps;
    // O nome também pode mudar com a pessoa no escritório (playerRenamed, #49).
    if (state.me && this.nameTag.text !== state.me.name) this.nameTag.setText(state.me.name);
    const mine = state.me ? state.players.get(state.me.id) : undefined;
    if (!mine || mine.appearance === this.appearanceSource) return;
    this.appearanceSource = mine.appearance;
    this.textureKey = this.swapTexture(this.player, this.textureKey, appearanceOf(mine));
  }

  private syncRemotes(): void {
    const { state } = this.deps;
    const meId = state.me?.id;
    for (const player of state.players.values()) {
      if (player.id === meId) continue;
      let remote = this.remotes.get(player.id);
      if (!remote) {
        const textureKey = this.people.acquire(appearanceOf(player));
        remote = {
          sprite: this.add.sprite(player.x, player.y, textureKey, 0).setDisplayOrigin(PERSON_FRAME / 2, FOOT_Y),
          name: this.label(player.name),
          statusDot: this.createStatusDot(),
          voiceMark: this.createVoiceMark(),
          liveBadge: new LiveBadge(this, LABEL_DEPTH),
          focusTag: new FocusTag(this, LABEL_DEPTH),
          bubble: new BubbleView(this, BUBBLE_DEPTH),
          track: new Track(),
          textureKey,
          appearanceSource: player.appearance,
        };
        this.remotes.set(player.id, remote);
      } else if (player.appearance !== remote.appearanceSource) {
        remote.appearanceSource = player.appearance;
        remote.textureKey = this.swapTexture(remote.sprite, remote.textureKey, appearanceOf(player));
      }
      if (remote.name.text !== player.name) remote.name.setText(player.name);
      const last = remote.track.last();
      if (!last || last.x !== player.x || last.y !== player.y) remote.track.push(player.x, player.y);
    }
    for (const [id, remote] of this.remotes) {
      if (state.players.has(id)) continue;
      remote.sprite.destroy();
      remote.name.destroy();
      remote.statusDot.destroy();
      remote.voiceMark.destroy();
      remote.liveBadge.destroy();
      remote.focusTag.destroy();
      remote.bubble.destroy();
      this.bubbles.forget(id);
      this.people.release(remote.textureKey);
      this.remotes.delete(id);
    }
  }

  /** O recado do dono (#105): um post-it acima do nome e da placa da mesa (`above`, a partir de `plate`), sem sair do mapa. Dá o lugar dele no mapa, no zoom de agora. */
  private notePaper(plate: Point, above: number, note: string): () => Box {
    const text = this.add
      .text(0, 0, note, {
        fontFamily: "monospace",
        fontSize: "7px",
        color: NOTE_INK,
        align: "center",
        resolution: 4,
        // O avançado quebra também uma palavra só, maior que a linha.
        wordWrap: { width: NOTE_TEXT_WIDTH, useAdvancedWrap: true },
      })
      .setOrigin(0.5, 0);
    const width = Math.ceil(text.width) + 8;
    const height = Math.ceil(text.height) + 6;
    text.setPosition(width / 2, 3);
    const paper = this.add
      .graphics()
      .fillStyle(NOTE_PAPER, 1)
      .fillRect(0, 0, width, height)
      .lineStyle(1, CLOSED_SIGN_BORDER, 1)
      .strokeRect(0, 0, width, height);
    const group = this.labelGroup(plate, [paper, text]).setDepth(SMALL_TEXT_DEPTH + 1);
    const place = () => {
      const size = this.labelSize;
      const left = Math.max(0, Math.min(plate.x - (width / 2) * size, this.map.widthPx - width * size));
      const top = Math.max(0, plate.y + (above - height) * size);
      group.setScale(size).setPosition(Math.round(left), Math.round(top));
    };
    place();
    this.deskObjects.push(group);
    this.deskLabels.push(place);
    return () => ({ left: group.x, right: group.x + width * group.scale, top: group.y, bottom: group.y + height * group.scale });
  }

  private smallText(x: number, y: number, text: string, color: string): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { fontFamily: "monospace", fontSize: "7px", color, resolution: 4, ...OUTLINE })
      .setOrigin(0.5, 1);
  }

  private label(text: string): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, text, { fontFamily: "monospace", fontSize: "8px", color: "#ffffff", resolution: 4, ...OUTLINE })
      .setOrigin(0.5, 1)
      .setDepth(LABEL_DEPTH);
  }

  private createStatusDot(): Phaser.GameObjects.Arc {
    return this.add.circle(0, 0, 2.5, 0x38d973).setStrokeStyle(1, CLOSED_SIGN_BORDER).setDepth(LABEL_DEPTH).setVisible(false);
  }

  private createVoiceMark(): Phaser.GameObjects.Image {
    return this.add.image(0, 0, voiceMarkKey("muted")).setDisplaySize(VOICE_MARK_SIZE, VOICE_MARK_SIZE).setDepth(LABEL_DEPTH).setVisible(false);
  }

  private placeVoiceMark(image: Phaser.GameObjects.Image, name: Phaser.GameObjects.Text, playerId: number | undefined): void {
    const mark = playerId === undefined ? null : this.deps.voiceMark(playerId);
    if (mark === null) {
      image.setVisible(false);
      return;
    }
    if (image.texture.key !== voiceMarkKey(mark)) image.setTexture(voiceMarkKey(mark));
    const size = this.labelSize;
    image
      .setDisplaySize(VOICE_MARK_SIZE * size, VOICE_MARK_SIZE * size)
      .setPosition(name.x + name.displayWidth / 2 + (VOICE_MARK_SIZE / 2 + 1) * size, name.y - name.displayHeight / 2)
      .setVisible(true);
  }

  private placeLiveBadge(badge: LiveBadge, name: Phaser.GameObjects.Text, mark: Phaser.GameObjects.Image, sharing: boolean | undefined): void {
    if (!sharing) return badge.hide();
    const taken = mark.visible ? VOICE_MARK_SIZE + 1 : 0;
    badge.show(name.x + name.displayWidth / 2 + (taken + 2) * this.labelSize, name.y - name.displayHeight / 2, this.labelSize);
  }

  /** Ausente fica meio transparente (#60); num servidor sem `FEATURE_STATUS`, todo mundo normal. */
  private alphaFor(status: PlayerStatus | undefined): number {
    return this.deps.state.features.includes(FEATURE_STATUS) ? statusAlpha(status) : 1;
  }

  /** Bolinha de status à esquerda do nome (#60): escondida sem status ou num servidor sem `FEATURE_STATUS`. */
  private placeStatusDot(dot: Phaser.GameObjects.Arc, name: Phaser.GameObjects.Text, status: PlayerStatus | undefined, focus: Focus | undefined): void {
    const color = this.deps.state.features.includes(FEATURE_STATUS) ? statusColor(status, focus) : null;
    if (color === null) {
      dot.setVisible(false);
      return;
    }
    const size = this.labelSize;
    dot.setFillStyle(color).setScale(size).setPosition(name.x - name.displayWidth / 2 - 4 * size, name.y - name.displayHeight / 2).setVisible(true);
  }
}

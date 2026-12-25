import { z } from "zod";
import { bubbleAt, type DeskStates } from "./desk-bubble.js";
import { DESK_ID_PATTERN, roomAt, type OfficeMap, type Point } from "./map.js";

/** O servidor entende a tela compartilhada (#118): as mensagens abaixo e a conexão `/ws/screen`. */
export const FEATURE_SCREEN = "screen";

export const SCREEN = {
  /** AV1 até 1920×1080. Medido: texto mais nítido que no H.264, e mais leve que no VP9. */
  codec: "av01.0.08M.08",
  maxWidth: 1920,
  maxHeight: 1080,
  fps: 15,
  /** O que cada pessoa que assiste recebe, no máximo e no mínimo, em bits por segundo. */
  maxBitrate: 2_000_000,
  minBitrate: 300_000,
  /** O som do computador, quando a pessoa o liga: sai da conta da imagem. */
  soundBitrate: 96_000,
  soundMaxBytes: 1500,
  /** A miniatura do primeiro quadro (128×72, em JPEG), dentro da mensagem. */
  previewMaxChars: 16_000,
  /** O alvo de envio de quem hospeda, somando todas as telas do escritório. */
  officeBitrate: 12_000_000,
  /** Um quadro inteiro medido tem de 70 a 180 KB. */
  maxPacketBytes: 1024 * 1024,
} as const;

/** Onde uma tela é compartilhada: uma sala, ou uma mesa com dono. */
export const ScreenPlace = z.object({ kind: z.enum(["room", "desk"]), id: z.string().regex(DESK_ID_PATTERN) });
export type ScreenPlace = z.infer<typeof ScreenPlace>;

const shareId = z.number().int().min(1).max(0xffff_ffff);

/** O primeiro quadro, já pequeno demais para se ler um texto de tamanho normal: é o que vê quem ainda não assiste. */
export const ScreenThumb = z
  .string()
  .max(SCREEN.previewMaxChars)
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/);

/** A tela no ar num lugar. `viewers`: quantas pessoas recebem a imagem agora. */
export const ScreenShare = z.object({ id: shareId, place: ScreenPlace, userId: z.number().int().min(1), name: z.string(), viewers: z.number().int().min(0), preview: ScreenThumb.optional() });
export type ScreenShare = z.infer<typeof ScreenShare>;

/** App → servidor (#118). Só vai a um servidor que anunciou `FEATURE_SCREEN`. */
export const ScreenStart = z.object({ type: z.literal("screenStart"), place: ScreenPlace });
export const ScreenStop = z.object({ type: z.literal("screenStop"), id: shareId });
/** `active: true` outra vez pede um quadro inteiro (a imagem não abriu). */
export const ScreenWatch = z.object({ type: z.literal("screenWatch"), id: shareId, active: z.boolean() });

/** Só de quem compartilha: a miniatura, no começo e a cada troca do que ele mostra. */
export const ScreenPreview = z.object({ type: z.literal("screenPreview"), id: shareId, image: ScreenThumb });

/** `notHere`: o servidor não vê a pessoa ali, ou ela não pode compartilhar ali; `connection`: falta a `/ws/screen`. */
export const ScreenRefusal = z.enum(["busy", "notHere", "connection"]);
export type ScreenRefusal = z.infer<typeof ScreenRefusal>;
export const ScreenEndReason = z.enum(["stopped", "byHost", "leftPlace", "connection"]);
export type ScreenEndReason = z.infer<typeof ScreenEndReason>;

/** Servidor → app (#118). Só a quem está no lugar da tela; null: acabou, ou você saiu de lá. Um app antigo ignora. */
export const ScreenState = z.object({ type: z.literal("screenState"), share: ScreenShare.nullable() });
export const ScreenAccepted = z.object({ type: z.literal("screenAccepted"), id: shareId });
export const ScreenRefused = z.object({ type: z.literal("screenRefused"), reason: ScreenRefusal });
/** Só a quem compartilha: a qualidade de agora e, com `keyFrame`, o pedido de um quadro inteiro. */
export const ScreenTune = z.object({ type: z.literal("screenTune"), id: shareId, bitrate: z.number().int().min(1), keyFrame: z.boolean() });
/** Só a quem compartilhava. `by`: quem parou, em "byHost". */
export const ScreenEnded = z.object({ type: z.literal("screenEnded"), id: shareId, reason: ScreenEndReason, by: z.string().optional() });

/** Onde uma tela alcança quem está neste ponto; null no corredor, em mesa sem dono e em qualquer outro canto. */
export function screenPlaceAt(map: Pick<OfficeMap, "rooms" | "desks">, desks: DeskStates, point: Point): ScreenPlace | null {
  const room = roomAt(map, point);
  if (room !== null) return { kind: "room", id: room };
  const desk = bubbleAt(map, desks, point);
  return desk ? { kind: "desk", id: desk.id } : null;
}

export function samePlace(a: ScreenPlace | null, b: ScreenPlace | null): boolean {
  return a !== null && b !== null && a.kind === b.kind && a.id === b.id;
}

/** Na sala, qualquer pessoa compartilha; na mesa, só o dono dela. */
export function canShareAt(place: ScreenPlace | null, desks: DeskStates, userId: number): boolean {
  if (place === null) return false;
  return place.kind === "room" || desks.get(place.id)?.ownerId === userId;
}

/** Quanto cada pessoa recebe, com `viewers` assistindo no escritório todo. */
export function screenBitrate(viewers: number): number {
  return Math.round(Math.min(SCREEN.maxBitrate, Math.max(SCREEN.minBitrate, SCREEN.officeBitrate / Math.max(1, viewers))));
}

/** O número da tela (u32), o que vai dentro (u8: 0 quadro, 1 quadro inteiro, 2 som) e o tempo em ms (u32; no som, a contagem dos pacotes). */
const HEADER_BYTES = 9;
export const SCREEN_MAX_MESSAGE = HEADER_BYTES + SCREEN.maxPacketBytes;

export interface ScreenPacket {
  id: number;
  /** Um quadro inteiro, que não depende dos anteriores. */
  key: boolean;
  timeMs: number;
  data: Uint8Array;
  /** 20 ms do som do computador, em Opus. */
  sound?: true;
}

/** O pacote é o mesmo nos dois sentidos: o servidor repassa os bytes como chegaram. */
export function encodeScreen({ id, key, timeMs, data, sound }: ScreenPacket): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(HEADER_BYTES + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, id);
  view.setUint8(4, sound ? 2 : key ? 1 : 0);
  view.setUint32(5, timeMs);
  out.set(data, HEADER_BYTES);
  return out;
}

/** Null se está vazio, cortado, sem número ou acima do teto. */
export function parseScreen(packet: Uint8Array): ScreenPacket | null {
  if (packet.length <= HEADER_BYTES || packet.length > SCREEN_MAX_MESSAGE) return null;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const id = view.getUint32(0);
  const flag = view.getUint8(4);
  if (id === 0 || flag > 2 || (flag === 2 && packet.length > HEADER_BYTES + SCREEN.soundMaxBytes)) return null;
  return { id, key: flag === 1, timeMs: view.getUint32(5), data: packet.subarray(HEADER_BYTES), ...(flag === 2 ? { sound: true as const } : {}) };
}

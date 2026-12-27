import { inZone, pieceImage, roomAt, type MapProp, type OfficeMap, type Point } from "@workforces/protocol";

/** A TV na parede de uma sala de reunião (#150): por ela se conduz a reunião. */
export interface MeetingTv {
  prop: MapProp;
  room: string;
}

/** A peça dela no mapa, apagada. */
const TV_OFF = "tv";
/** Quantas imagens ela tem (`tv-1`, `tv-2`...), e por quanto tempo mostra cada uma. */
export const TV_PICTURES = 7;
export const TV_HOLD_MS = 8_000;
/** Quanto abaixo dela a pessoa para, já no chão, e a que distância do lado dela, para não a tapar. */
const TV_FRONT_PX = 40;
const TV_SIDE_PX = 18;

/** A TV de cada sala; com mais de uma na mesma sala, a primeira. */
export function meetingTvs(map: Pick<OfficeMap, "props" | "rooms">): MeetingTv[] {
  const found = new Map<string, MeetingTv>();
  for (const prop of map.props) {
    const room = prop.sprite === TV_OFF ? roomAt(map, prop) : null;
    if (room !== null && !found.has(room)) found.set(room, { prop, room });
  }
  return [...found.values()];
}

/** A TV sob este ponto do mapa. */
export function tvAt<T extends MeetingTv>(tvs: readonly T[], point: Point | null): T | null {
  return point === null ? null : (tvs.find(({ prop }) => inZone(pieceImage(prop), point)) ?? null);
}

/** Onde parar para usar a TV, do melhor para o pior: ao lado dela, ou na frente, se dos lados não há chão. */
export function tvSpots({ prop }: MeetingTv): Point[] {
  const side = pieceImage(prop).width / 2 + TV_SIDE_PX;
  return [-side, side, 0].map((dx) => ({ x: prop.x + dx, y: prop.y + TV_FRONT_PX }));
}

/**
 * A imagem da TV agora. Quem conduz a reunião e a hora do computador dão a ordem: ela muda de uma reunião para outra, e todos veem mais
 * ou menos a mesma. Com um número primo de imagens, qualquer passo passa por todas antes de repetir.
 */
export function tvPicture(now: number, hostId: number): string {
  const step = 1 + (hostId % (TV_PICTURES - 1));
  return `tv-${1 + ((Math.floor(now / TV_HOLD_MS) * step + hostId) % TV_PICTURES)}`;
}

/** O que a TV mostra agora: apagada sem reunião (`hostId` null) e, com as animações desligadas, a mesma imagem até a reunião acabar. */
export function tvFrame(shown: string, hostId: number | null, animated: boolean, now: number): string {
  if (hostId === null) return TV_OFF;
  return shown === TV_OFF || animated ? tvPicture(now, hostId) : shown;
}

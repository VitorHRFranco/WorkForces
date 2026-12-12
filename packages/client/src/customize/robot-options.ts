import { ROBOT_ACCESSORIES, ROBOT_COLORS, type MessageKey, type RobotAccessory, type RobotColor, type RobotStyle } from "@workforces/protocol";

/** As amostras das 8 cores na aba Robô (#75): o tom médio de cada paleta em `tools/art/build_art.py`. */
export const ROBOT_COLOR_SWATCHES: Record<RobotColor, string> = {
  classic: "#b3c2cf",
  red: "#df5656",
  orange: "#eb8338",
  yellow: "#ebd04a",
  green: "#4ebd74",
  teal: "#3eb5b0",
  purple: "#9668e0",
  pink: "#e673aa",
};

/** A chave do rótulo de uma cor do robô. */
export function robotColorLabel(color: RobotColor): MessageKey {
  return `robot.color.${color}` as MessageKey;
}

/** A chave do rótulo de um acessório do robô. */
export function robotAccessoryLabel(accessory: RobotAccessory): MessageKey {
  return `robot.acc.${accessory}` as MessageKey;
}

/** O "Aleatório" da aba Robô: uma cor e um acessório sorteados (não manda nada ao servidor sozinho). */
export function randomRobotStyle(random: () => number = Math.random): RobotStyle {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;
  return { v: 1, color: pick(ROBOT_COLORS), accessory: pick(ROBOT_ACCESSORIES) };
}

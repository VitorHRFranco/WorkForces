import { z } from "zod";

/** As escolhas do estilo do robô (#75), na ordem da aba "Robô" do Personalizar. */
export const ROBOT_COLORS = ["classic", "red", "orange", "yellow", "green", "teal", "purple", "pink"] as const;
export const ROBOT_ACCESSORIES = ["none", "hat", "antenna", "glasses", "bow", "headset", "crown", "beanie"] as const;

export type RobotColor = (typeof ROBOT_COLORS)[number];
export type RobotAccessory = (typeof ROBOT_ACCESSORIES)[number];

/**
 * O estilo dos robôs dos agentes de uma pessoa (#75): uma cor e um acessório, válidos em todo escritório para todos os
 * agentes dela.
 */
export const RobotStyle = z.object({
  v: z.literal(1),
  color: z.enum(ROBOT_COLORS),
  accessory: z.enum(ROBOT_ACCESSORIES),
});
export type RobotStyle = z.infer<typeof RobotStyle>;

/** O robô padrão: a cor clássica de hoje e nenhum acessório. */
export const DEFAULT_ROBOT_STYLE: RobotStyle = { v: 1, color: "classic", accessory: "none" };

/** O estilo se ele vale aqui; senão null (de um app mais novo, malformado ou ausente). Nunca lança. */
export function parseRobotStyle(value: unknown): RobotStyle | null {
  const parsed = RobotStyle.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Texto que identifica o estilo: o JSON com as chaves sempre na mesma ordem, qualquer que seja a do objeto. */
export function robotStyleKey(style: RobotStyle): string {
  const { v, color, accessory } = style;
  return JSON.stringify({ v, color, accessory });
}

import { z } from "zod";

/** As escolhas do estilo da mesa (#63), na ordem da aba "Mesa" do Personalizar. */
export const DESK_COLORS = ["wood", "white", "black", "gray"] as const;
export const LAPTOP_COLORS = ["dark", "light"] as const;
export const DESK_PLANTS = ["none", "bromeliad", "flowers"] as const;

/**
 * O estilo da mesa de uma pessoa: a cor da mesa, a do notebook e um enfeite. É dela, como o personagem: vale em todo
 * escritório. À parte do `Appearance`, que é preso à versão do catálogo do personagem.
 */
export const DeskStyle = z.object({
  v: z.literal(1),
  desk: z.enum(DESK_COLORS),
  laptop: z.enum(LAPTOP_COLORS),
  plant: z.enum(DESK_PLANTS),
});
export type DeskStyle = z.infer<typeof DeskStyle>;

/** O estilo se ele vale aqui; senão null (de um app mais novo, malformado ou ausente). Nunca lança. */
export function parseDeskStyle(value: unknown): DeskStyle | null {
  const parsed = DeskStyle.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Texto que identifica o estilo: o JSON com as chaves sempre na mesma ordem, qualquer que seja a do objeto. */
export function deskStyleKey(style: DeskStyle): string {
  const { v, desk, laptop, plant } = style;
  return JSON.stringify({ v, desk, laptop, plant });
}

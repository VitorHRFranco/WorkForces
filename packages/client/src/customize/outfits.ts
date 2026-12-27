import { appearanceKey, type Appearance, type MessageKey } from "@workforces/protocol";
import { t } from "../i18n";
import { SANTA_RED, withBody } from "./options";

export type OutfitGroup = "work" | "casual" | "christmas" | "halloween" | "junina";

/** O que um outfit veste; o que ele não diz (chapéu, cardigã, suspensório, gravata) sai. */
type Wear = Pick<Appearance, "top" | "legs" | "feet"> & Partial<Pick<Appearance, "hat" | "cardigan" | "suspenders" | "bowtie">> & { beard?: "santa-beard" };

/** Um conjunto pronto (#128, #129). `only`: o corpo em que ele aparece, quando a saia é a graça dele. */
export interface Outfit {
  id: string;
  group: OutfitGroup;
  only?: Appearance["body"];
  wear: Wear;
}

export const OUTFITS: readonly Outfit[] = [
  { id: "blazer", group: "work", wear: { top: { style: "shirt-17", color: "Navy" }, legs: { style: "pants-03", color: "Charcoal" }, feet: { style: "shoes", color: "Black" } } },
  { id: "formal", group: "work", wear: { top: { style: "shirt-07", color: "White" }, legs: { style: "pants-03", color: "Navy" }, feet: { style: "shoes", color: "Leather" } } },
  { id: "cardigan", group: "work", wear: { top: { style: "shirt-07", color: "Powder" }, legs: { style: "pants-03", color: "Oak" }, feet: { style: "shoes", color: "Brown" }, cardigan: "Garnet" } },
  { id: "suspenders", group: "work", wear: { top: { style: "shirt-07", color: "White" }, legs: { style: "pants-03", color: "Charcoal" }, feet: { style: "shoes", color: "Black" }, suspenders: "Black", bowtie: "Red" } },
  { id: "polo", group: "work", wear: { top: { style: "shirt-09", color: "Forest" }, legs: { style: "pants-03", color: "Dove" }, feet: { style: "shoes", color: "Brown" } } },
  { id: "office-skirt", group: "work", only: "feminine", wear: { top: { style: "shirt-12", color: "White" }, legs: { style: "skirt-01", color: "Navy" }, feet: { style: "shoes", color: "Black" } } },
  { id: "jeans", group: "casual", wear: { top: { style: "shirt-04", color: "Teal" }, legs: { style: "pants-04", color: "Denim" }, feet: { style: "sneakers", color: "Navy" } } },
  { id: "hoodie", group: "casual", wear: { top: { style: "shirt-16", color: "Gray" }, legs: { style: "pants-03", color: "Denim" }, feet: { style: "sneakers", color: "Red" } } },
  { id: "striped", group: "casual", wear: { top: { style: "shirt-14", color: "Navy" }, legs: { style: "shorts-01", color: "Dove" }, feet: { style: "sneakers", color: "Teal" } } },
  { id: "plaid", group: "casual", wear: { top: { style: "shirt-15", color: "Emerald" }, legs: { style: "pants-04", color: "Denim" }, feet: { style: "boots-folded", color: "Brown" } } },
  { id: "workout", group: "casual", wear: { top: { style: "shirt-10", color: "Red" }, legs: { style: "shorts-01", color: "Black" }, feet: { style: "sneakers", color: "Black" }, hat: { style: "cap", color: "Black" } } },
  { id: "cold", group: "casual", wear: { top: { style: "shirt-01", color: "Mustard" }, legs: { style: "pants-03", color: "Denim" }, feet: { style: "boots-rimmed", color: "Brown" }, cardigan: "Forest", hat: { style: "beanie", color: "Mustard" } } },
  { id: "summer", group: "casual", wear: { top: { style: "shirt-11", color: "Coral" }, legs: { style: "shorts-01", color: "Linen" }, feet: { style: "sandals", color: "Leather" } } },
  { id: "full-skirt", group: "casual", only: "feminine", wear: { top: { style: "shirt-06", color: "White" }, legs: { style: "skirt-02", color: "Teal" }, feet: { style: "sandals", color: "Leather" } } },
  { id: "santa", group: "christmas", wear: { top: { style: "santa-coat", color: SANTA_RED }, legs: { style: "pants-03", color: SANTA_RED }, feet: { style: "boots", color: "Black" }, hat: { style: "santa-hat", color: SANTA_RED }, beard: "santa-beard" } },
  { id: "reindeer", group: "christmas", wear: { top: { style: "christmas-sweater", color: SANTA_RED }, legs: { style: "skirt-01", color: "Charcoal" }, feet: { style: "boots", color: "Brown" }, hat: { style: "reindeer", color: "Red" } } },
  { id: "elf", group: "christmas", wear: { top: { style: "santa-coat", color: "Green" }, legs: { style: "pants-03", color: SANTA_RED }, feet: { style: "boots-folded", color: "Brown" }, hat: { style: "elf-hat", color: "Green" } } },
  { id: "witch", group: "halloween", wear: { top: { style: "shirt-01", color: "Black" }, legs: { style: "skirt-02", color: "Purple" }, feet: { style: "boots", color: "Black" }, hat: { style: "witch-hat", color: "Purple" } } },
  { id: "skeleton", group: "halloween", wear: { top: { style: "skeleton-top", color: "Black" }, legs: { style: "skeleton-pants", color: "Black" }, feet: { style: "shoes", color: "Black" } } },
  { id: "pumpkin", group: "halloween", wear: { top: { style: "pumpkin-sweater", color: "Orange" }, legs: { style: "pants-03", color: "Black" }, feet: { style: "boots", color: "Black" }, hat: { style: "cat-ears", color: "Black" } } },
  { id: "patched", group: "junina", wear: { top: { style: "shirt-15", color: "Red" }, legs: { style: "patched-pants", color: "Denim" }, feet: { style: "boots", color: "Brown" }, hat: { style: "straw-hat", color: "Red" } } },
  { id: "junina", group: "junina", only: "feminine", wear: { top: { style: "shirt-15", color: "Blue" }, legs: { style: "junina-skirt", color: SANTA_RED }, feet: { style: "sandals", color: "Leather" }, hat: { style: "straw-hat", color: "Spring" } } },
  { id: "green-plaid", group: "junina", wear: { top: { style: "shirt-15", color: "Forest" }, legs: { style: "skirt-02", color: "Mustard" }, feet: { style: "boots", color: "Brown" }, hat: { style: "straw-hat", color: "Yellow" } } },
];

export const outfitLabel = (id: string): string => t(`outfit.${id}` as MessageKey);

/** Os outfits que aparecem para um corpo. */
export const outfitsFor = (body: Appearance["body"]): Outfit[] => OUTFITS.filter((outfit) => !outfit.only || outfit.only === body);

/** A barba com outro outfit: a do Papai Noel sai com o dele, e volta a de quando a tela abriu (`before`); a escolhida à mão fica. */
function beardWith(look: Appearance, before: Appearance): Appearance["beard"] {
  if (look.beard !== "santa-beard") return look.beard;
  return before.beard === "santa-beard" ? null : before.beard;
}

/** A pessoa com o outfit: troca só o que se veste. No Masculino, a saia dele vira calça na mesma cor; no Feminino, vai sem a barba. */
export function wearOutfit(look: Appearance, outfit: Outfit, before: Appearance): Appearance {
  const { beard, ...clothes } = outfit.wear;
  const worn: Appearance = { ...look, hat: null, cardigan: null, suspenders: null, bowtie: null, ...structuredClone(clothes), beard: beard ?? beardWith(look, before) };
  return withBody(worn, look.body);
}

/** "Como eu estava": a roupa, o chapéu e a barba de quando a tela abriu, no corpo de agora. */
export function undress(look: Appearance, before: Appearance): Appearance {
  const { top, legs, feet, hat, cardigan, suspenders, bowtie, beard } = before;
  return withBody({ ...look, top, legs, feet, hat, cardigan, suspenders, bowtie, beard }, look.body);
}

/** Se a pessoa está com o outfit, sem mudança nenhuma. */
export const isWearing = (look: Appearance, outfit: Outfit, before: Appearance): boolean => appearanceKey(wearOutfit(look, outfit, before)) === appearanceKey(look);

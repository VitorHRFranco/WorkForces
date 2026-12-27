/** Qual menu da pilha do escritório está aberto (spec 8): só um por vez. */
export type OpenMenu = "agent" | "office" | null;

/** Clicar no botão do menu aberto fecha; clicar no outro troca. */
export function toggleMenu(current: OpenMenu, clicked: "agent" | "office"): OpenMenu {
  return current === clicked ? null : clicked;
}

/** Esc fecha o menu, menos com o foco num campo: ali a tecla é do campo (o Esc do chat fecha o chat, não o menu). */
export function menuAfterKey(current: OpenMenu, key: string, typingInField: boolean): OpenMenu {
  return key === "Escape" && !typingInField ? null : current;
}

/**
 * O menu depois de um clique num botão da pilha: o botão do próprio menu alterna, o do outro troca, e "Meus agentes" ou
 * "Personalizar personagem" fecham o menu aberto (senão ele ficava embaixo do modal, e um Esc fecharia os dois).
 */
export function menuAfterStackClick(current: OpenMenu, clicked: "own" | "customize" | "agent" | "office"): OpenMenu {
  return clicked === "own" || clicked === "customize" ? null : toggleMenu(current, clicked);
}

export type OfficeItem = "status" | "recado" | "mesa" | "reunioes" | "decorar" | "menu";

/** Os minis do menu Escritório, na ordem: status quando o servidor entende (#60), o recado idem (#77), mesa só para quem tem mesa, reuniões quando o servidor entende (#124); decorar para o dono e os admins (#127); e o menu do Esc, para quem usa o mouse (#82: Sair e Computadores ficam nele). Idioma e Créditos ficam no menu inicial (#40); convites não existem mais (#42). */
export function officeItems({ desk, status, note = false, schedule = false, decor = false }: { desk: { closed: boolean } | null; status: boolean; note?: boolean; schedule?: boolean; decor?: boolean }): OfficeItem[] {
  const items: OfficeItem[] = [];
  if (status) items.push("status");
  // O recado (#77) logo depois do status, quando o servidor entende.
  if (note) items.push("recado");
  if (desk) items.push("mesa");
  if (schedule) items.push("reunioes");
  if (decor) items.push("decorar");
  items.push("menu");
  return items;
}

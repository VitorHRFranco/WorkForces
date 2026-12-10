import { FEATURE_ADMIN } from "@workforces/protocol";
import type { PersonRow } from "./people-list";

/** Um botão de administração no painel de quem está online (#71). */
export type AdminButton = "kick" | "ban" | "promote" | "demote";

/**
 * Os botões que você vê na linha de alguém (#71). Só para admins, num servidor com `FEATURE_ADMIN`; nunca na própria linha
 * nem na do dono (nenhuma ação de admin vale contra ele). O servidor confere tudo de novo: isto só esconde botões.
 */
export function adminButtons(me: { id: number; isAdmin: boolean; isOwner: boolean }, row: PersonRow, features: readonly string[]): AdminButton[] {
  if (!features.includes(FEATURE_ADMIN) || !me.isAdmin || row.me || row.id === me.id || row.role === "owner") return [];
  return row.role === "admin" ? ["kick", "ban", "demote"] : ["kick", "ban", "promote"];
}

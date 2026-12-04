import { fetchAnchor } from "../net/pinned.js";
import { parseInviteLink, type Invite } from "../links.js";
import { tr } from "../i18n.js";

/** Lê o convite e, se ele leva um pino, busca a âncora do escritório e confere; o aviso diz o que fazer. */
export async function prepareInvite(
  link: string,
  fetchAnchorImpl: typeof fetchAnchor = fetchAnchor,
): Promise<{ ok: true; invite: Invite; anchor: string | null } | { ok: false; notice: string }> {
  const invite = parseInviteLink(link);
  if ("error" in invite) return { ok: false, notice: invite.error };
  if (invite.pin === null) return { ok: true, invite, anchor: null };
  const result = await fetchAnchorImpl(invite.server, invite.pin);
  if (result.ok) return { ok: true, invite, anchor: result.anchor };
  if (result.error === "mismatch") {
    return { ok: false, notice: tr("app.join.pinMismatch") };
  }
  return { ok: false, notice: tr("app.join.unreachable", { host: new URL(invite.server).host }) };
}

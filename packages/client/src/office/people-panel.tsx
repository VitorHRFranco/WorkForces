import type { Appearance, Focus, PlayerStatus } from "@workforces/protocol";
import { statusColor } from "../game/status-dot";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import type { IconName } from "../theme/icons";
import type { AdminButton } from "./admin-actions";
import { focusStatus } from "./focus";
import type { PersonRow } from "./people-list";
import type { VoiceMark } from "../voice";
import { PersonThumb } from "./person-thumb";

/** A cor da bolinha de status em CSS (as mesmas do mapa, #60). */
function dotColor(status: PlayerStatus, focus: Focus | undefined): string {
  return `#${(statusColor(status, focus) ?? 0).toString(16).padStart(6, "0")}`;
}

const ADMIN_ICON: Record<AdminButton, IconName> = { kick: "expulsar", ban: "banir", promote: "promover", demote: "rebaixar" };

/** A voz no painel (#89). */
export interface PeopleVoice {
  markOf(id: number): VoiceMark | null;
  isSilenced(id: number): boolean;
  onSilence(id: number): void;
}

const VOICE_ICON: Record<VoiceMark, IconName> = { speaking: "microfone", muted: "microfoneMudo", deaf: "headsetMudo" };

/** A administração no painel (#71): só para admins. */
export interface PeopleAdmin {
  buttonsFor(row: PersonRow): AdminButton[];
  onAction(button: AdminButton, row: PersonRow): void;
  /** Quantas contas estão banidas (null enquanto carrega). */
  bannedCount: number | null;
  onOpenBanned(): void;
}

/**
 * O painel "Quem está aqui" (#62), aberto pelo "N online" do alto: um botão por pessoa (clicar leva você até ela). A sua
 * linha fica no topo e não é botão (ir até si mesmo não faz nada). `showStatus`: o servidor entende status (#60); aí quem
 * não mandou nenhum aparece como disponível.
 */
export function PeoplePanel({
  rows,
  meeting = [],
  appearanceOf,
  showStatus,
  onPick,
  onMessage,
  canNudge,
  onNudge,
  invites,
  onEndMeeting,
  endMeetingLabel,
  admin,
  voice,
}: {
  rows: PersonRow[];
  /** Quem está na sala de reunião (#78); vazio = ninguém (ou servidor sem salas). */
  meeting?: readonly string[];
  appearanceOf(id: number): Appearance;
  showStatus: boolean;
  onPick(personId: number): void;
  /** Abre a conversa privada com a pessoa (#76); ausente num servidor que não entende privadas. */
  onMessage?(personId: number): void;
  /** Quem dá para cutucar agora (#107), e o clique no botão. */
  canNudge?(row: PersonRow): boolean;
  onNudge?(row: PersonRow): void;
  /** Você conduz uma reunião (#122): o convite em cada linha. */
  invites?: { has(personId: number): boolean; onInvite(personId: number): void };
  /** Admin do escritório: encerra a reunião dos outros (#122). */
  onEndMeeting?(): void;
  endMeetingLabel?: string;
  /** Só para admins (#71): os botões em cada linha e os banidos no rodapé. */
  admin?: PeopleAdmin;
  /** Quem fala e quem mutou, e o botão de silenciar alguém só para você (#89). */
  voice?: PeopleVoice;
}) {
  return (
    <div class="people-panel" role="dialog" aria-label={t("people.title")}>
      <p class="people-title">{t("people.title")}</p>
      {meeting.length > 0 && <p class="people-meeting">{t("people.inMeeting", { names: meeting.join(", ") })}</p>}
      {onEndMeeting && (
        <button type="button" class="people-end-meeting" onClick={onEndMeeting}>
          {endMeetingLabel}
        </button>
      )}
      <ul class="people-list">
        {rows.map((row) => {
          const status = row.status ?? "available";
          const statusText = row.focus ? focusStatus(row.focus) : t(`status.${status}`);
          const mark = voice?.markOf(row.id) ?? null;
          const silenced = voice?.isSilenced(row.id) ?? false;
          const silenceLabel = t(silenced ? "voice.unsilence" : "voice.silence", { name: row.name });
          const content = (
            <>
              <PersonThumb appearance={appearanceOf(row.id)} />
              <span class="person-text">
                <span class="person-name">
                  {row.name}
                  {row.me && <span class="person-you"> ({t("people.you")})</span>}
                  {row.role && <span class={`person-role role-${row.role}`}>{t(row.role === "owner" ? "people.owner" : "people.admin")}</span>}
                </span>
                {row.agents > 0 && (
                  <span class="person-agents">{row.agents === 1 ? t("people.agentsOne", { count: 1 }) : t("people.agentsMany", { count: row.agents })}</span>
                )}
                {/* Em foco, o texto fica à vista: diz até quando (#177). O leitor de tela o lê na bolinha. */}
                {showStatus && row.focus && (
                  <span class="person-focus" aria-hidden="true">
                    {statusText}
                  </span>
                )}
              </span>
              {mark && (
                <span class={`person-voice is-${mark}`} title={t(`voice.${mark}`)}>
                  <Icon name={VOICE_ICON[mark]} size={16} />
                  <span class="sr-only">{t(`voice.${mark}`)}</span>
                </span>
              )}
              {showStatus && (
                <>
                  <span class="person-status" style={{ background: dotColor(status, row.focus) }} title={statusText} aria-hidden="true" />
                  <span class="sr-only">{statusText}</span>
                </>
              )}
            </>
          );
          const buttons = admin?.buttonsFor(row) ?? [];
          const messageLabel = t("people.message", { name: row.name });
          const invited = invites?.has(row.id) ?? false;
          const inviteLabel = t(invited ? "meeting.alreadyInvited" : "meeting.inviteName", { name: row.name });
          const nudgeLabel = t("nudge.action", { name: row.name });
          return (
            <li key={row.id} class="person-line">
              {row.me ? (
                <div class="person-row is-me">{content}</div>
              ) : (
                <button type="button" class="person-row" title={t("people.goTo", { name: row.name })} onClick={() => onPick(row.id)}>
                  {content}
                </button>
              )}
              {invites && !row.me && (
                <button type="button" class={invited ? "person-message is-invited" : "person-message"} title={inviteLabel} aria-label={inviteLabel} disabled={invited} onClick={() => invites.onInvite(row.id)}>
                  <Icon name={invited ? "check" : "convite"} size={16} />
                </button>
              )}
              {onMessage && !row.me && (
                <button type="button" class="person-message" title={messageLabel} aria-label={messageLabel} onClick={() => onMessage(row.id)}>
                  <Icon name="chat" size={16} />
                </button>
              )}
              {onNudge && canNudge?.(row) && (
                <button type="button" class="person-message" title={nudgeLabel} aria-label={nudgeLabel} onClick={() => onNudge(row)}>
                  <Icon name="cutucar" size={16} />
                </button>
              )}
              {voice && !row.me && (
                <button type="button" class={silenced ? "person-message is-silenced" : "person-message"} title={silenceLabel} aria-label={silenceLabel} onClick={() => voice.onSilence(row.id)}>
                  <Icon name={silenced ? "somMudo" : "som"} size={16} />
                </button>
              )}
              {buttons.length > 0 && (
                <span class="person-admin">
                  {buttons.map((button) => {
                    const label = t(`admin.${button}Name`, { name: row.name });
                    return (
                      <button key={button} type="button" class={`person-admin-button admin-${button}`} title={label} aria-label={label} onClick={() => admin?.onAction(button, row)}>
                        <Icon name={ADMIN_ICON[button]} size={16} />
                      </button>
                    );
                  })}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {admin && (
        <button type="button" class="people-banned" onClick={admin.onOpenBanned}>
          {admin.bannedCount === null ? t("admin.banned") : t("admin.bannedCount", { count: admin.bannedCount })}
        </button>
      )}
    </div>
  );
}

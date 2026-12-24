import type { MeetingInfo } from "@workforces/protocol";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";

/** A reunião da sala em que você está (#122), no alto à esquerda. Os botões de conduzir são só de quem conduz. */
export function MeetingBar({
  meeting,
  mine,
  hostName,
  onStart,
  onInvite,
  onClose,
  onEnd,
}: {
  /** null: ninguém iniciou uma reunião nesta sala. */
  meeting: MeetingInfo | null;
  mine: boolean;
  hostName: string;
  onStart(): void;
  onInvite(): void;
  onClose(closed: boolean): void;
  onEnd(): void;
}) {
  const button = (label: string, onClick: () => void) => (
    <PostIt paper="azul" size="pequeno" class="wf-botao" label={label} hint={null} onClick={onClick}>
      {label}
    </PostIt>
  );
  if (!meeting) return <div class="meeting-bar is-empty">{button(t("meeting.start"), onStart)}</div>;
  return (
    <div class="notice meeting-bar" role="group" aria-label={t("meeting.region")}>
      <span class="meeting-title">
        {mine ? t("meeting.yours") : t("meeting.of", { name: hostName })}
        {meeting.closed && <span class="meeting-closed">{t("map.closed")}</span>}
      </span>
      {mine && button(t("meeting.invite"), onInvite)}
      {mine && button(t(meeting.closed ? "meeting.open" : "meeting.close"), () => onClose(!meeting.closed))}
      {mine && button(t("meeting.end"), onEnd)}
    </div>
  );
}

/** Quem convidar (#122): uma linha por pessoa, com o botão escrito. */
export function InvitePicker({ people, invited, onInvite }: { people: readonly { id: number; name: string }[]; invited(id: number): boolean; onInvite(id: number): void }) {
  return (
    <div class="people-panel" role="dialog" aria-label={t("meeting.inviteTitle")}>
      <p class="people-title">{t("meeting.inviteTitle")}</p>
      {people.length === 0 && <p class="people-meeting">{t("meeting.nobody")}</p>}
      <ul class="people-list">
        {people.map(({ id, name }) => (
          <li key={id} class="invite-line">
            <span class="person-name">{name}</span>
            {invited(id) ? (
              <span class="invite-done">{t("meeting.invitedMark")}</span>
            ) : (
              <PostIt paper="verde" size="pequeno" class="wf-botao" label={t("meeting.inviteName", { name })} hint={null} onClick={() => onInvite(id)}>
                {t("meeting.invite")}
              </PostIt>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Na frente da porta fechada (#123): de quem é a reunião, e o botão de bater. */
export function KnockBar({ hostName, waiting, onKnock }: { hostName: string; /** Já bateu, e espera a resposta. */ waiting: boolean; onKnock(): void }) {
  return (
    <div class="notice meeting-bar" role="status">
      <span class="meeting-title">{t("meeting.shut", { name: hostName })}</span>
      {waiting ? (
        <span class="invite-done">{t("knock.waiting")}</span>
      ) : (
        <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("knock.action")} hint={null} onClick={onKnock}>
          {t("knock.action")}
        </PostIt>
      )}
    </div>
  );
}

/** Quem está batendo na porta da sua reunião (#123), uma linha por pessoa. */
export function KnockRequests({ people, onAnswer }: { people: readonly { id: number; name: string }[]; onAnswer(id: number, letIn: boolean): void }) {
  return (
    <>
      {people.map(({ id, name }) => (
        <div key={id} class="notice meeting-bar meeting-invite" role="status">
          <span class="meeting-title">{t("knock.received", { name })}</span>
          <PostIt paper="verde" size="pequeno" class="wf-botao" label={t("knock.letInName", { name })} hint={null} onClick={() => onAnswer(id, true)}>
            {t("knock.letIn")}
          </PostIt>
          <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("knock.declineName", { name })} hint={null} onClick={() => onAnswer(id, false)}>
            {t("knock.decline")}
          </PostIt>
        </div>
      ))}
    </>
  );
}

/** O convite para uma reunião (#122), ou a porta que abriram para você (#123): fica até a pessoa responder, entrar ou a reunião acabar. */
export function MeetingInvite({ name, letIn = false, onGo, onDecline }: { name: string; letIn?: boolean; onGo(): void; onDecline(): void }) {
  const go = t(letIn ? "knock.enter" : "meeting.go");
  return (
    <div class="notice meeting-bar meeting-invite" role="status">
      <span class="meeting-title">{t(letIn ? "knock.welcome" : "meeting.received", { name })}</span>
      <PostIt paper="verde" size="pequeno" class="wf-botao" label={go} hint={null} onClick={onGo}>
        {go}
      </PostIt>
      <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("meeting.decline")} hint={null} onClick={onDecline}>
        {t("meeting.decline")}
      </PostIt>
    </div>
  );
}

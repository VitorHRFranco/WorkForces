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

/** O convite para uma reunião (#122): fica até a pessoa responder, entrar na sala ou a reunião acabar. */
export function MeetingInvite({ name, onGo, onDecline }: { name: string; onGo(): void; onDecline(): void }) {
  return (
    <div class="notice meeting-bar meeting-invite" role="status">
      <span class="meeting-title">{t("meeting.received", { name })}</span>
      <PostIt paper="verde" size="pequeno" class="wf-botao" label={t("meeting.go")} hint={null} onClick={onGo}>
        {t("meeting.go")}
      </PostIt>
      <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("meeting.decline")} hint={null} onClick={onDecline}>
        {t("meeting.decline")}
      </PostIt>
    </div>
  );
}

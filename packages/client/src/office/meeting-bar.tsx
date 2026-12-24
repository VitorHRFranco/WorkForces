import type { MeetingInfo, ScheduledMeeting } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { minutesUntil } from "./schedule-time";

/** A reunião e o quadro da sala em que você está (#122, #119), no alto à esquerda. Os botões de conduzir são só de quem conduz. */
export function MeetingBar({
  meeting,
  mine,
  hostName,
  hasMeetings = true,
  confirmSecretErase = false,
  onStart,
  onInvite,
  onClose,
  onEnd,
  onBoard,
}: {
  /** null: ninguém iniciou uma reunião nesta sala. */
  meeting: MeetingInfo | null;
  mine: boolean;
  hostName: string;
  /** Servidor entende reuniões (#122); se falso, mostra só o quadro. */
  hasMeetings?: boolean;
  /** Pede confirmação na própria faixa antes de abrir a porta ou encerrar (o quadro reservado será apagado, #119). */
  confirmSecretErase?: boolean;
  onStart(): void;
  onInvite(): void;
  onClose(closed: boolean): void;
  onEnd(): void;
  /** Presente quando o servidor suporta o quadro branco (#119). */
  onBoard?: () => void;
}) {
  const [pendingAction, setPendingAction] = useState<"open" | "end" | null>(null);

  useEffect(() => {
    if (!mine || !meeting?.closed) setPendingAction(null);
  }, [mine, meeting?.closed]);

  const button = (label: string, onClick: () => void, paper: "azul" | "amarelo" | "escuro-2" = "azul") => (
    <PostIt paper={paper} size="pequeno" class="wf-botao" label={label} hint={null} onClick={onClick}>
      {label}
    </PostIt>
  );

  if (!meeting) {
    return (
      <div class="meeting-bar is-empty">
        {hasMeetings && button(t("meeting.start"), onStart)}
        {onBoard && button(t("board.button"), onBoard)}
      </div>
    );
  }

  if (pendingAction !== null && mine && meeting.closed) {
    const confirmLabel = t(pendingAction === "open" ? "meeting.open" : "meeting.end");
    return (
      <div class="notice meeting-bar" role="group" aria-label={t("meeting.region")}>
        <span class="meeting-title">{t("board.secretEraseConfirm")}</span>
        {button(
          confirmLabel,
          () => {
            const action = pendingAction;
            setPendingAction(null);
            if (action === "open") onClose(false);
            else onEnd();
          },
          "amarelo",
        )}
        {button(t("common.cancel"), () => setPendingAction(null), "escuro-2")}
      </div>
    );
  }

  return (
    <div class="notice meeting-bar" role="group" aria-label={t("meeting.region")}>
      <span class="meeting-title">
        {mine ? t("meeting.yours") : t("meeting.of", { name: hostName })}
        {meeting.closed && <span class="meeting-closed">{t("map.closed")}</span>}
      </span>
      {onBoard && button(t("board.button"), onBoard)}
      {mine && button(t("meeting.invite"), onInvite)}
      {mine &&
        button(t(meeting.closed ? "meeting.open" : "meeting.close"), () => {
          if (meeting.closed && confirmSecretErase) setPendingAction("open");
          else onClose(!meeting.closed);
        })}
      {mine &&
        button(t("meeting.end"), () => {
          if (meeting.closed && confirmSecretErase) setPendingAction("end");
          else onEnd();
        })}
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

/** Avisos de reuniões marcadas (#124): lembrete com minutos reais, aviso na hora e aviso de sala ocupada por outra reunião. */
export function ScheduleAlerts({
  alerts,
  meId,
  now,
  otherHostInRoom,
  onGo,
  onDecline,
  onDismiss,
}: {
  alerts: readonly { kind: "soon" | "now"; meeting: ScheduledMeeting }[];
  meId: number;
  now: number;
  /** Quando há outra reunião em andamento na sala (outro hostId), devolve o nome de quem a conduz; senão, null. */
  otherHostInRoom(room: string): string | null;
  onGo(meeting: ScheduledMeeting): void;
  onDecline(id: number): void;
  onDismiss(id: number): void;
}) {
  return (
    <>
      {alerts.map(({ kind, meeting }) => {
        const isHost = meeting.host.id === meId;
        const otherHost = isHost && kind === "now" ? otherHostInRoom(meeting.room) : null;
        let text: string;
        if (kind === "soon") {
          const minutes = minutesUntil(meeting.startsAt, now);
          text = minutes === 1 ? t("schedule.soonOne", { title: meeting.title }) : t("schedule.soonMany", { title: meeting.title, minutes });
        } else if (otherHost !== null) {
          text = t("schedule.nowBusyRoom", { title: meeting.title, name: otherHost });
        } else {
          text = t("schedule.now", { title: meeting.title });
        }
        return (
          <div key={meeting.id} class="notice meeting-bar meeting-invite schedule-alert" role="status">
            <span class="meeting-title">{text}</span>
            <span class="schedule-alert-actions">
              <PostIt paper="verde" size="pequeno" class="wf-botao" label={t("schedule.go")} hint={null} onClick={() => onGo(meeting)}>
                {t("schedule.go")}
              </PostIt>
              {!isHost && (
                <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("schedule.declineName", { title: meeting.title })} hint={null} onClick={() => onDecline(meeting.id)}>
                  {t("schedule.decline")}
                </PostIt>
              )}
              <PostIt paper="escuro-2" size="pequeno" class="wf-botao schedule-alert-close" label={t("schedule.dismiss")} onClick={() => onDismiss(meeting.id)}>
                <Icon name="fechar" size={14} />
              </PostIt>
            </span>
          </div>
        );
      })}
    </>
  );
}

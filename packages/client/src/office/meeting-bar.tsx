import type { MeetingInfo, ScheduledMeeting } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import type { PageRect } from "../game/office-scene";
import { t } from "../i18n";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { MapCard } from "./map-card";
import { minutesUntil } from "./schedule-time";
import "./meeting-card.css";

export interface MeetingProps {
  /** null: ninguém iniciou uma reunião nesta sala. */
  meeting: MeetingInfo | null;
  mine: boolean;
  hostName: string;
  /** Quem dá para convidar, e se já tem convite. */
  people: readonly { id: number; name: string; invited: boolean }[];
  onStart(): void;
  onInvite(id: number): void;
  onClose(closed: boolean): void;
  onEnd(): void;
}

function BarButton({ label, paper = "azul", onClick }: { label: string; paper?: "azul" | "amarelo" | "verde" | "escuro-2"; onClick(): void }) {
  return (
    <PostIt paper={paper} size="pequeno" class="wf-botao" label={label} hint={null} onClick={onClick}>
      {label}
    </PostIt>
  );
}

/** A reunião da sala em que você está (#122): iniciar, ou de quem ela é. Os botões de conduzir são só de quem conduz. */
function MeetingControls({ meeting, mine, hostName, people, onStart, onInvite, onClose, onEnd }: MeetingProps) {
  /** Com algo no quadro reservado, o próprio cartão confirma antes de abrir a porta ou encerrar (#119). */
  const [pendingAction, setPendingAction] = useState<"open" | "end" | null>(null);
  const erases = meeting?.closed === true && meeting.boardUsed === true;
  const [inviting, setInviting] = useState(false);

  useEffect(() => {
    if (!mine || !erases) setPendingAction(null);
    if (!mine) setInviting(false);
  }, [mine, erases]);

  if (!meeting) return <BarButton label={t("meeting.start")} paper="verde" onClick={onStart} />;

  if (pendingAction !== null && mine && erases) {
    return (
      <>
        <span class="meeting-title">{t("board.secretEraseConfirm")}</span>
        <div class="meeting-actions">
          <BarButton
            label={t(pendingAction === "open" ? "meeting.open" : "meeting.end")}
            paper="amarelo"
            onClick={() => {
              const action = pendingAction;
              setPendingAction(null);
              if (action === "open") onClose(false);
              else onEnd();
            }}
          />
          <BarButton label={t("common.cancel")} paper="escuro-2" onClick={() => setPendingAction(null)} />
        </div>
      </>
    );
  }

  return (
    <>
      <span class="meeting-title">
        {mine ? t("meeting.yours") : t("meeting.of", { name: hostName })}
        {meeting.closed && <span class="meeting-closed">{t("map.closed")}</span>}
      </span>
      {mine && (
        <div class="meeting-actions">
          <BarButton label={t("meeting.invite")} onClick={() => setInviting(!inviting)} />
          <BarButton
            label={t(meeting.closed ? "meeting.open" : "meeting.close")}
            onClick={() => {
              if (erases) setPendingAction("open");
              else onClose(!meeting.closed);
            }}
          />
          <BarButton
            label={t("meeting.end")}
            onClick={() => {
              if (erases) setPendingAction("end");
              else onEnd();
            }}
          />
        </div>
      )}
      {mine && inviting && <InvitePicker people={people} onInvite={onInvite} />}
    </>
  );
}

/** A reunião no cartão preso à TV da sala (#150). */
export function MeetingCard({ rect, onDismiss, ...meeting }: MeetingProps & { rect(): PageRect | null; onDismiss(): void }) {
  return (
    <MapCard class="reuniao-cartao" label={t("meeting.region")} rect={rect} onClose={onDismiss}>
      <MeetingControls {...meeting} />
    </MapCard>
  );
}

/** Num mapa próprio, o que a parede da sala não tem fica no alto da tela: a reunião, sem uma TV, e o quadro (#119), sem um quadro. */
export function MeetingBar({ meeting, onBoard }: { meeting: MeetingProps | null; onBoard?: () => void }) {
  return (
    <div class={`meeting-bar ${meeting?.meeting ? "notice" : "is-empty"}`} role="group" aria-label={t("meeting.region")}>
      {meeting && <MeetingControls {...meeting} />}
      {onBoard && <BarButton label={t("board.button")} onClick={onBoard} />}
    </div>
  );
}

/** Quem convidar (#122): uma linha por pessoa, com o botão escrito. */
function InvitePicker({ people, onInvite }: Pick<MeetingProps, "people" | "onInvite">) {
  return (
    <div class="meeting-guests" role="group" aria-label={t("meeting.inviteTitle")}>
      <p class="people-title">{t("meeting.inviteTitle")}</p>
      {people.length === 0 && <p class="people-meeting">{t("meeting.nobody")}</p>}
      <ul class="people-list">
        {people.map(({ id, name, invited }) => (
          <li key={id} class="invite-line">
            <span class="person-name">{name}</span>
            {invited ? (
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

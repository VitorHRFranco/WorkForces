import {
  SCHEDULE_DURATIONS,
  SCHEDULE_GUESTS_MAX,
  SCHEDULE_TITLE_MAX,
  ScheduleTitle,
  type BusySlot,
  type ScheduleDuration,
  type ScheduleOutcome,
  type SchedulePerson,
  type ScheduledMeeting,
} from "@workforces/protocol";
import { useEffect, useId, useMemo, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";
import { Modal } from "./modal";
import { defaultDraft, dstNotice, formatClock, timeZoneLabel, toInstant, whenText } from "./schedule-time";

/** Acima desta quantidade de colegas, o formulário mostra a busca simples de convidados (#124). */
const GUEST_SEARCH_THRESHOLD = 6;
/** Sem resposta do servidor nesse tempo, o formulário volta a aceitar o envio. */
const SUBMIT_TIMEOUT_MS = 10_000;

type ListEntry =
  | { kind: "mine"; startsAt: number; orderId: number; room: string; meeting: ScheduledMeeting }
  | { kind: "busy"; startsAt: number; orderId: number; room: string; slot: BusySlot; key: string };

/**
 * Janela "Reuniões" (#124): mostra as próximas reuniões (e horários ocupados pelos outros),
 * deixa cancelar com confirmação na própria janela, clicar em "Não vou" e marcar uma nova.
 */
export function ScheduleModal({
  rooms,
  mine,
  busy,
  people,
  meId,
  isAdmin,
  now,
  reconnecting,
  onResult,
  onCreate,
  onCancel,
  onDecline,
  onClose,
}: {
  rooms: readonly { id: string; name: string }[];
  mine: readonly ScheduledMeeting[];
  busy: readonly BusySlot[];
  people: readonly SchedulePerson[] | null;
  meId: number;
  isAdmin: boolean;
  now: number;
  reconnecting: boolean;
  onResult(listener: (result: ScheduleOutcome, clash?: BusySlot) => void): () => void;
  onCreate(draft: { room: string; title: string; startsAt: number; minutes: ScheduleDuration; guests: number[] }): boolean;
  onCancel(id: number): void;
  onDecline(id: number): void;
  onClose(): void;
}) {
  const [view, setView] = useState<"list" | "form">("list");
  /** Id da reunião aguardando confirmação para cancelar, na própria janela (sem confirm() do navegador). */
  const [confirming, setConfirming] = useState<number | null>(null);

  // Rascunho do formulário: vive no componente, então reconectar não perde o que foi digitado.
  const [title, setTitle] = useState("");
  const [room, setRoom] = useState(() => rooms[0]?.id ?? "");
  const [day, setDay] = useState(() => defaultDraft(now).day);
  const [time, setTime] = useState(() => defaultDraft(now).time);
  const [minutes, setMinutes] = useState<ScheduleDuration>(30);
  const [selectedGuests, setSelectedGuests] = useState<ReadonlySet<number>>(() => new Set());
  const [guestSearch, setGuestSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const titleInput = useRef<HTMLInputElement>(null);

  const ids = {
    subject: useId(),
    room: useId(),
    day: useId(),
    time: useId(),
    duration: useId(),
    search: useId(),
  };

  useEffect(() => {
    if (!room && rooms[0]) setRoom(rooms[0].id);
  }, [room, rooms]);

  useEffect(() => {
    if (view === "form") titleInput.current?.focus();
  }, [view]);

  // Se a reunião que aguardava confirmação sumiu (acabou ou outro cancelou), fecha a confirmação.
  useEffect(() => {
    if (confirming === null) return;
    const exists = mine.some((m) => m.id === confirming) || busy.some((b) => b.id === confirming);
    if (!exists) setConfirming(null);
  }, [confirming, mine, busy]);

  // Resposta do servidor ao marcar: sucesso volta para a lista; erro mantém tudo preenchido.
  useEffect(() => {
    return onResult((result, clash) => {
      submittingRef.current = false;
      setSubmitting(false);
      if (result === "created") {
        setError(null);
        setView("list");
        return;
      }
      if (result === "clash" && clash) {
        const from = formatClock(clash.startsAt);
        const to = formatClock(clash.startsAt + clash.minutes * 60_000);
        setError(t("schedule.err.clash", { from, to }));
        return;
      }
      if (result === "past" || result === "tooFar" || result === "tooMany") {
        setError(t(`schedule.err.${result}`));
        return;
      }
      setError(t("schedule.err.sendFailed"));
    });
  }, [onResult]);

  useEffect(() => {
    if (!submitting) return;
    const timer = setTimeout(() => {
      submittingRef.current = false;
      setSubmitting(false);
      setError(t("schedule.err.sendFailed"));
    }, SUBMIT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [submitting]);

  // Se a conexão cair no meio do envio, libera o botão com erro claro mantendo o que foi preenchido.
  useEffect(() => {
    if (reconnecting && submittingRef.current) {
      submittingRef.current = false;
      setSubmitting(false);
      setError(t("schedule.err.sendFailed"));
    }
  }, [reconnecting]);

  const roomName = (roomId: string) => rooms.find((r) => r.id === roomId)?.name ?? roomId;

  const entries = useMemo<ListEntry[]>(() => {
    const items: ListEntry[] = [
      ...mine.map((meeting): ListEntry => ({ kind: "mine", startsAt: meeting.startsAt, orderId: meeting.id, room: meeting.room, meeting })),
      ...busy.map(
        (slot, index): ListEntry => ({
          kind: "busy",
          startsAt: slot.startsAt,
          orderId: slot.id ?? 0,
          room: slot.room,
          slot,
          key: slot.id !== undefined ? `busy-${slot.id}` : `busy-${slot.room}-${slot.startsAt}-${slot.minutes}-${index}`,
        }),
      ),
    ];
    items.sort((a, b) => a.startsAt - b.startsAt || a.orderId - b.orderId || a.room.localeCompare(b.room));
    return items;
  }, [mine, busy]);

  const otherPeople = useMemo(() => (people ?? []).filter((person) => person.id !== meId), [people, meId]);
  const filteredPeople = useMemo(() => {
    const query = guestSearch.trim().toLocaleLowerCase();
    if (!query) return otherPeople;
    return otherPeople.filter((person) => person.name.toLocaleLowerCase().includes(query));
  }, [otherPeople, guestSearch]);

  const openForm = () => {
    const draft = defaultDraft(Date.now());
    setTitle("");
    setRoom(rooms[0]?.id ?? "");
    setDay(draft.day);
    setTime(draft.time);
    setMinutes(30);
    setSelectedGuests(new Set());
    setGuestSearch("");
    setError(null);
    setConfirming(null);
    submittingRef.current = false;
    setSubmitting(false);
    setView("form");
  };

  const toggleGuest = (id: number) => {
    setSelectedGuests((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < SCHEDULE_GUESTS_MAX) next.add(id);
      return next;
    });
  };

  const trimmedTitle = title.trim();
  const titleCount = Array.from(trimmedTitle).length;
  const titleTooLong = titleCount > SCHEDULE_TITLE_MAX;
  const previewInstant = toInstant(day, time);
  const tzLabel = timeZoneLabel(previewInstant ?? now);
  const dst = previewInstant === null ? null : dstNotice(day, time, previewInstant);

  const submitForm = (event: Event) => {
    event.preventDefault();
    if (submittingRef.current) return;
    if (rooms.length === 0 || !room) {
      setError(t("schedule.noRooms"));
      return;
    }
    if (trimmedTitle === "") {
      setError(t("schedule.subjectRequired"));
      titleInput.current?.focus();
      return;
    }
    if (titleTooLong) {
      setError(t("schedule.subjectTooLong", { max: SCHEDULE_TITLE_MAX }));
      titleInput.current?.focus();
      return;
    }
    if (!ScheduleTitle.safeParse(trimmedTitle).success) {
      setError(t("schedule.subjectInvalid"));
      titleInput.current?.focus();
      return;
    }
    const startsAt = toInstant(day, time);
    if (startsAt === null) {
      setError(t("schedule.err.invalidTime"));
      return;
    }
    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    const sent = onCreate({
      room,
      title: trimmedTitle,
      startsAt,
      minutes,
      guests: [...selectedGuests],
    });
    if (!sent) {
      submittingRef.current = false;
      setSubmitting(false);
      setError(t("schedule.err.sendFailed"));
    }
  };

  const handleEscape = () => {
    if (view === "form") {
      if (!submittingRef.current) {
        setError(null);
        setView("list");
      }
      return;
    }
    if (confirming !== null) {
      setConfirming(null);
      return;
    }
    onClose();
  };

  const renderConfirm = (id: number) => (
    <div class="schedule-confirm" role="group" aria-label={t("schedule.cancelConfirm")}>
      <span>{t("schedule.cancelConfirm")}</span>
      <PostIt
        paper="amarelo"
        size="pequeno"
        class="wf-botao"
        label={t("schedule.cancelYes")}
        hint={null}
        onClick={() => {
          setConfirming(null);
          onCancel(id);
        }}
      >
        {t("schedule.cancelYes")}
      </PostIt>
      <PostIt paper="escuro-2" size="pequeno" class="wf-botao" label={t("schedule.keep")} hint={null} onClick={() => setConfirming(null)} autoFocus>
        {t("schedule.keep")}
      </PostIt>
    </div>
  );

  return (
    <Modal
      title={t(view === "form" ? "schedule.new" : "schedule.title")}
      onClose={onClose}
      onEscape={handleEscape}
      onBack={
        view === "form"
          ? () => {
              if (!submittingRef.current) {
                setError(null);
                setView("list");
              }
            }
          : undefined
      }
    >
      {view === "list" ? (
        <div class="schedule-list-view">
          {rooms.length === 0 ? (
            <p class="muted">{t("schedule.noRooms")}</p>
          ) : (
            <div class="schedule-top-action">
              <PostIt paper="amarelo" size="pequeno" class="wf-botao" label={t("schedule.new")} hint={null} onClick={openForm}>
                {t("schedule.new")}
              </PostIt>
            </div>
          )}
          {entries.length === 0 ? (
            <p class="schedule-empty muted">{t("schedule.empty")}</p>
          ) : (
            <ul class="schedule-list">
              {entries.map((entry) => {
                if (entry.kind === "busy") {
                  const { slot } = entry;
                  const canCancel = isAdmin && slot.id !== undefined;
                  return (
                    <li key={entry.key} class="schedule-item is-busy">
                      <div class="schedule-item-body">
                        <span class="schedule-item-title">{t("schedule.roomTaken")}</span>
                        <span class="schedule-item-meta">
                          {whenText(slot.startsAt, now)} · {t("schedule.minutes", { minutes: slot.minutes })}
                          {rooms.length > 1 ? ` · ${roomName(slot.room)}` : ""}
                        </span>
                      </div>
                      {canCancel && (
                        <div class="schedule-item-actions">
                          {confirming === slot.id ? (
                            renderConfirm(slot.id!)
                          ) : (
                            <PostIt
                              paper="escuro-2"
                              size="pequeno"
                              class="wf-botao"
                              label={t("schedule.cancelName", { title: t("schedule.roomTaken") })}
                              hint={null}
                              onClick={() => setConfirming(slot.id!)}
                            >
                              {t("schedule.cancel")}
                            </PostIt>
                          )}
                        </div>
                      )}
                    </li>
                  );
                }

                const { meeting } = entry;
                const isHost = meeting.host.id === meId;
                const myGuest = meeting.guests.find((guest) => guest.id === meId);
                const myDeclined = myGuest?.declined === true;
                const canCancel = isHost || isAdmin;
                return (
                  <li key={meeting.id} class="schedule-item">
                    <div class="schedule-item-body">
                      <span class="schedule-item-title">{meeting.title}</span>
                      <span class="schedule-item-meta">
                        {whenText(meeting.startsAt, now)} · {t("schedule.minutes", { minutes: meeting.minutes })}
                        {rooms.length > 1 ? ` · ${roomName(meeting.room)}` : ""}
                      </span>
                      <span class="schedule-item-people">
                        {isHost ? (
                          meeting.guests.length === 0 ? (
                            t("schedule.onlyYou")
                          ) : (
                            <>
                              {t("schedule.with", { names: "" }).trimEnd()}{" "}
                              {meeting.guests.map((guest, index) => (
                                <span key={guest.id} class={guest.declined ? "schedule-guest-declined" : undefined}>
                                  {index > 0 ? ", " : ""}
                                  {guest.declined ? t("schedule.guestDeclined", { name: guest.name }) : guest.name}
                                </span>
                              ))}
                            </>
                          )
                        ) : (
                          <>
                            {t("schedule.by", { name: meeting.host.name })}
                            {myDeclined && (
                              <>
                                {" · "}
                                <span class="schedule-you-declined">{t("schedule.youDeclined")}</span>
                              </>
                            )}
                          </>
                        )}
                      </span>
                    </div>
                    <div class="schedule-item-actions">
                      {confirming === meeting.id ? (
                        renderConfirm(meeting.id)
                      ) : (
                        <>
                          {!isHost && !myDeclined && (
                            <PostIt
                              paper="escuro-2"
                              size="pequeno"
                              class="wf-botao"
                              label={t("schedule.declineName", { title: meeting.title })}
                              hint={null}
                              onClick={() => onDecline(meeting.id)}
                            >
                              {t("schedule.decline")}
                            </PostIt>
                          )}
                          {canCancel && (
                            <PostIt
                              paper="escuro-2"
                              size="pequeno"
                              class="wf-botao"
                              label={t("schedule.cancelName", { title: meeting.title })}
                              hint={null}
                              onClick={() => setConfirming(meeting.id)}
                            >
                              {t("schedule.cancel")}
                            </PostIt>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <form class="schedule-form" onSubmit={submitForm}>
          <div class="schedule-field">
            <div class="schedule-label-row">
              <label for={ids.subject}>{t("schedule.subject")}</label>
              <span class={`schedule-count${titleTooLong ? " is-invalid" : ""}`}>
                {t("schedule.subjectCount", { count: titleCount, max: SCHEDULE_TITLE_MAX })}
              </span>
            </div>
            <input
              ref={titleInput}
              id={ids.subject}
              type="text"
              value={title}
              autoFocus
              maxLength={SCHEDULE_TITLE_MAX * 2}
              placeholder={t("schedule.subjectPlaceholder")}
              onInput={(event) => setTitle((event.target as HTMLInputElement).value)}
            />
          </div>

          {rooms.length > 1 && (
            <div class="schedule-field">
              <label for={ids.room}>{t("schedule.room")}</label>
              <select id={ids.room} value={room} onChange={(event) => setRoom((event.target as HTMLSelectElement).value)}>
                {rooms.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div class="schedule-when-row">
            <div class="schedule-field">
              <label for={ids.day}>{t("schedule.day")}</label>
              <input id={ids.day} type="date" value={day} onInput={(event) => setDay((event.target as HTMLInputElement).value)} />
            </div>
            <div class="schedule-field">
              <label for={ids.time}>{t("schedule.time")}</label>
              <div class="schedule-time-wrap">
                <input id={ids.time} type="time" value={time} onInput={(event) => setTime((event.target as HTMLInputElement).value)} />
                <span class="schedule-tz" title={tzLabel}>
                  {tzLabel}
                </span>
              </div>
            </div>
          </div>

          {dst && (
            <p class="schedule-dst" role="status">
              {dst.kind === "gap" ? t("schedule.dstGap", { time: dst.time }) : t("schedule.dstAmbiguous", { time: dst.time, zone: dst.zone })}
            </p>
          )}

          <div class="schedule-field">
            <label for={ids.duration}>{t("schedule.duration")}</label>
            <select
              id={ids.duration}
              value={String(minutes)}
              onChange={(event) => setMinutes(Number((event.target as HTMLSelectElement).value) as ScheduleDuration)}
            >
              {SCHEDULE_DURATIONS.map((duration) => (
                <option key={duration} value={String(duration)}>
                  {t("schedule.minutes", { minutes: duration })}
                </option>
              ))}
            </select>
          </div>

          <div class="schedule-field">
            <div class="schedule-label-row">
              <span>{t("schedule.guests")}</span>
              {selectedGuests.size > 0 && (
                <span class="schedule-count">
                  {selectedGuests.size === 1 ? t("schedule.guestsSelectedOne") : t("schedule.guestsSelected", { count: selectedGuests.size })}
                </span>
              )}
            </div>
            {people === null ? (
              <p class="muted">{t("common.loading")}</p>
            ) : otherPeople.length === 0 ? (
              <p class="muted">{t("schedule.guestsEmpty")}</p>
            ) : (
              <>
                {otherPeople.length > GUEST_SEARCH_THRESHOLD && (
                  <input
                    id={ids.search}
                    class="schedule-guest-search"
                    type="search"
                    value={guestSearch}
                    aria-label={t("schedule.guestsSearch")}
                    placeholder={t("schedule.guestsSearch")}
                    onInput={(event) => setGuestSearch((event.target as HTMLInputElement).value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.preventDefault();
                    }}
                  />
                )}
                <div class="schedule-guests-box" role="group" aria-label={t("schedule.guests")}>
                  {filteredPeople.length === 0 ? (
                    <p class="muted schedule-guests-empty">{t("schedule.guestsNoMatch")}</p>
                  ) : (
                    filteredPeople.map((person) => {
                      const checked = selectedGuests.has(person.id);
                      const disabled = !checked && selectedGuests.size >= SCHEDULE_GUESTS_MAX;
                      return (
                        <label key={person.id} class={`schedule-guest-item${disabled ? " is-disabled" : ""}`}>
                          <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggleGuest(person.id)} />
                          <span>{person.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>
                {selectedGuests.size >= SCHEDULE_GUESTS_MAX && <p class="muted schedule-guests-limit">{t("schedule.guestsLimit", { max: SCHEDULE_GUESTS_MAX })}</p>}
              </>
            )}
          </div>

          {error && (
            <p class="error schedule-error" role="alert">
              {error}
            </p>
          )}

          <div class="customize-actions">
            <PostIt
              paper="escuro-2"
              size="grande"
              class="cz-acao"
              label={t("common.cancel")}
              hint={null}
              disabled={submitting}
              onClick={() => {
                setError(null);
                setView("list");
              }}
            >
              {t("common.cancel")}
            </PostIt>
            <PostIt paper="amarelo" size="grande" class="cz-acao" label={t("schedule.new")} hint={null} submit disabled={submitting}>
              {t("schedule.new")}
            </PostIt>
          </div>
        </form>
      )}
    </Modal>
  );
}

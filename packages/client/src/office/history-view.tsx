import { parseAppearance, type DayHistory, type HistoryLines, type HistoryPerson } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { t } from "../i18n";
import { msUntilNextDay } from "./chat-format";
import {
  agentEvents,
  agentLines,
  agentWorking,
  durationLabel,
  formatDayLabel,
  formatTime,
  linesText,
  localDayKey,
  parseDayEnd,
  parseDayStart,
  recentDays,
  timelineSegments,
  totalWorking,
  type HistoryEventKind,
} from "./history-format";
import { PanelNotice } from "./panel-frame";
import { PersonThumb } from "./person-thumb";

/** Atualiza a barra ao vivo enquanto há agentes rodando hoje, mesmo sem mudança de estado. */
const LIVE_TICK_MS = 10_000;

function eventLabel(kind: HistoryEventKind): string {
  switch (kind) {
    case "called":
      return t("history.called");
    case "worked":
      return t("history.worked");
    case "idle":
      return t("history.idle");
    case "closed":
      return t("history.closed");
  }
}

/** "+120 −34" (#172): as linhas que entraram e saíram dos arquivos do projeto. */
function Lines({ lines }: { lines: HistoryLines }) {
  const text = linesText(lines);
  const hint = lines.together ? t("history.together") : undefined;
  return (
    <span class="history-lines" title={hint}>
      <span aria-hidden="true">
        <span class="history-added">{text.added}</span> <span class="history-removed">{text.removed}</span>
      </span>
      <span class="sr-only">
        {t("history.lines", { added: text.added.slice(1), removed: text.removed.slice(1) })}
        {hint && ` ${hint}`}
      </span>
    </span>
  );
}

/** O colega que usou o agente no período (#172), como ele estava no dia. */
function Person({ person }: { person: HistoryPerson }) {
  const appearance = parseAppearance(person.appearance);
  return (
    <span class="history-person" title={t("history.usedBy", { name: person.name })}>
      {appearance && <PersonThumb appearance={appearance} />}
      <span class="history-person-name" aria-hidden="true">
        {person.name}
      </span>
      <span class="sr-only">{t("history.usedBy", { name: person.name })}</span>
    </span>
  );
}

/** Aba "Histórico" em "Meus agentes" (#74): resumo do dia, linha do tempo e eventos por agente local. */
export function HistoryView({ openAgentIds }: { openAgentIds: ReadonlySet<string> }) {
  const [today, setToday] = useState(() => localDayKey(Date.now()));
  const [selectedDay, setSelectedDay] = useState(() => localDayKey(Date.now()));
  const [data, setData] = useState<DayHistory | null>(null);

  const dayChoices = recentDays(parseDayStart(today), 7);
  const isToday = selectedDay === today;

  // Na virada da meia-noite local, atualiza a lista de dias e acompanha "hoje" se ele estava aberto.
  useEffect(() => {
    const timer = setTimeout(() => {
      const nextToday = localDayKey(Date.now());
      setToday(nextToday);
      setSelectedDay((current) => (current === today ? nextToday : current));
    }, msUntilNextDay(Date.now()) + 100);
    return () => clearTimeout(timer);
  }, [today]);

  // Busca o dia escolhido e ouve mudanças ao vivo quando o dia mostrado é hoje.
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (!bridge?.history) {
        setData({ day: selectedDay, agents: [] });
        return;
      }
      void bridge.history.get(selectedDay).then(
        (result) => {
          if (alive) setData(result);
        },
        () => {
          if (alive) setData({ day: selectedDay, agents: [] });
        },
      );
    };
    load();
    if (!isToday) {
      return () => {
        alive = false;
      };
    }
    const off = bridge?.history?.onChange(load);
    const tick = setInterval(load, LIVE_TICK_MS);
    return () => {
      alive = false;
      off?.();
      clearInterval(tick);
    };
  }, [selectedDay, isToday]);

  const dayStart = parseDayStart(selectedDay);
  const dayEnd = parseDayEnd(selectedDay);
  const agentCount = data?.agents.length ?? 0;
  const totalTime = data ? durationLabel(totalWorking(data)) : durationLabel(0);
  const summaryText = agentCount === 1 ? t("history.summaryOne", { time: totalTime }) : t("history.summary", { agents: agentCount, time: totalTime });

  return (
    <div class="history-view">
      <div class="history-header">
        <div class="history-days" role="group" aria-label={t("history.days")}>
          {dayChoices.map((day) => (
            <button
              key={day}
              type="button"
              class={`history-day-btn${day === selectedDay ? " is-active" : ""}`}
              aria-pressed={day === selectedDay}
              onClick={() => setSelectedDay(day)}
            >
              {formatDayLabel(day, today)}
            </button>
          ))}
        </div>
        {data !== null && agentCount > 0 && <p class="history-summary">{summaryText}</p>}
      </div>

      {data === null ? (
        <PanelNotice text={t("common.loading")} />
      ) : agentCount === 0 ? (
        <PanelNotice text={t("history.empty")} />
      ) : (
        <div class="history-list">
          {data.agents.map((agent) => {
            const alias = agent.alias || t("agent.unnamed");
            const workedMs = agentWorking(agent.intervals);
            const workedText = durationLabel(workedMs);
            const lines = agentLines(agent.intervals);
            const segments = timelineSegments(agent.intervals, dayStart, dayEnd);
            const isOpen = isToday && openAgentIds.has(agent.agentId);
            const events = agentEvents(agent.intervals, isOpen, { dayStart, dayEnd });

            return (
              <article key={agent.agentId} class="history-card">
                <div class="history-card-head">
                  <div class="history-card-title">
                    <strong class="history-alias">{alias}</strong>
                    {agent.folder && (
                      <span class="history-folder" title={agent.folder}>
                        {agent.folder}
                      </span>
                    )}
                  </div>
                  <span class="history-agent-total">
                    {t("history.totalWorking", { time: workedText })}
                    {lines && <Lines lines={lines} />}
                  </span>
                </div>

                <div
                  class="history-bar"
                  role="img"
                  aria-label={t("history.timelineLabel", { name: alias, time: workedText })}
                >
                  {segments.map((segment, index) => (
                    <span
                      key={index}
                      class={`history-seg ${segment.state}`}
                      style={{ left: `${segment.left}%`, width: `${segment.width}%` }}
                    />
                  ))}
                </div>
                <div class="history-axis" aria-hidden="true">
                  <span>00:00</span>
                  <span>06:00</span>
                  <span>12:00</span>
                  <span>18:00</span>
                  <span>24:00</span>
                </div>

                <ul class="history-events">
                  {events.map((event, index) => (
                    <li key={index} class={`history-event is-${event.kind}`}>
                      <span class="history-event-main">
                        <span class="history-event-time">
                          {event.to !== undefined ? `${formatTime(event.from)}–${formatTime(event.to)}` : formatTime(event.from)}
                        </span>
                        <span class="history-event-kind">{eventLabel(event.kind)}</span>
                        {event.lines && <Lines lines={event.lines} />}
                        {event.by && (
                          <span class="history-people">
                            {event.by.map((person) => (
                              <Person key={person.userId} person={person} />
                            ))}
                          </span>
                        )}
                      </span>
                      {event.to !== undefined && (
                        <span class="history-event-dur">{durationLabel(event.to - event.from)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

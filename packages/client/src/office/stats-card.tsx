import { REACTIONS, type OfficeStatsSent } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { PageRect } from "../game/office-scene";
import { lang, t } from "../i18n";
import { Icon } from "../theme/icon";
import type { IconName } from "../theme/icons";
import { PostIt } from "../theme/postit";
import { durationLabel, localDayKey, parseDayStart } from "./history-format";
import { MapCard } from "./map-card";
import "./stats-card.css";
import { STATS_PERIODS, statsView, type StatsPeriod, type StatsView } from "./stats-view";

/** De quanto em quanto o cartão aberto pede os números de novo. */
const ASK_MS = 30_000;

/** Os números de todo o escritório (#176), presos ao painel da parede: só totais, sem nomes. */
export function StatsCard({ stats, rect, onAsk, onClose }: { /** Null até a primeira resposta do servidor. */ stats: OfficeStatsSent | null; rect(): PageRect | null; onAsk(): void; onClose(): void }) {
  const [period, setPeriod] = useState<StatsPeriod>("today");
  useEffect(() => {
    onAsk();
    const timer = setInterval(onAsk, ASK_MS);
    return () => clearInterval(timer);
  }, [onAsk]);

  if (!stats) return null;
  const now = Date.now();
  const view = statsView(stats, now);
  const values = view[period];
  const number = new Intl.NumberFormat(lang());
  const count = (one: "stats.meetingsOne" | "stats.peopleOne", many: "stats.meetingsMany" | "stats.peopleMany", n: number) => (n === 1 ? t(one) : t(many, { count: number.format(n) }));
  const { agentsAtOnce = 0, meetings = 0 } = values;
  return (
    <MapCard class="numeros-cartao" label={t("stats.card")} rect={rect} onClose={onClose}>
      <div class="numeros">
        <h3>{t("stats.card")}</h3>
        <div class="numeros-abas" role="group" aria-label={t("stats.period")}>
          {STATS_PERIODS.map((name) => {
            const label = name === "today" ? t("history.today") : t(`stats.${name}`);
            return (
              <PostIt key={name} paper={name === period ? "amarelo" : "escuro-2"} size="pequeno" label={label} hint={null} chosen={name === period} onClick={() => setPeriod(name)}>
                {label}
              </PostIt>
            );
          })}
        </div>
        {period === "week" && <Week days={view.days} today={localDayKey(now)} />}
        {period === "all" && <p class="numeros-desde">{t("stats.since", { date: new Intl.DateTimeFormat(lang(), { dateStyle: "long" }).format(stats.since) })}</p>}
        <dl>
          <Row icon="robo" color="azul" name={t("stats.agents")} note={agentsAtOnce > 1 ? t("stats.atOnce", { count: agentsAtOnce }) : null}>
            {durationLabel(values.agentMs ?? 0)}
          </Row>
          <Row icon="microfone" color="verde" name={t("stats.talk")}>
            {durationLabel(values.talkMs ?? 0)}
          </Row>
          <Row icon="calendario" color="laranja" name={t("stats.inMeeting")} note={meetings > 0 ? count("stats.meetingsOne", "stats.meetingsMany", meetings) : null}>
            {durationLabel(values.meetingMs ?? 0)}
          </Row>
          <Row icon="chat" color="rosa" name={t("stats.messages")}>
            {number.format(values.messages ?? 0)}
          </Row>
          <Row icon="conta" color="roxo" name={t("stats.together")}>
            {count("stats.peopleOne", "stats.peopleMany", values.people ?? 0)}
          </Row>
        </dl>
        <ul class="numeros-reacoes" aria-label={t("reactions.label")}>
          {REACTIONS.map((id) => (
            <li key={id}>
              <img src={`/sprites/reactions/${id}.png`} alt={t(`reactions.${id}`)} width={18} height={18} />
              {number.format(values[`react:${id}`] ?? 0)}
            </li>
          ))}
        </ul>
      </div>
    </MapCard>
  );
}

function Row({ icon, color, name, note, children }: { icon: IconName; color: string; name: string; note?: string | null; children: ComponentChildren }) {
  return (
    <div class="numeros-linha">
      <dt style={{ "--cor": `var(--wf-${color})` }}>
        <Icon name={icon} size={22} />
        <span>
          {name}
          {note && <small>{note}</small>}
        </span>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/** O trabalho dos agentes em cada um dos 7 dias. O valor de um dia aparece no alto, com o mouse ou o foco na barra dele. */
function Week({ days, today }: { days: StatsView["days"]; today: string }) {
  const [shown, setShown] = useState<string | null>(null);
  const most = Math.max(...days.map(({ agentMs }) => agentMs));
  const name = (day: string, weekday: "short" | "long") => (day === today ? t("history.today").toLocaleLowerCase(lang()) : new Intl.DateTimeFormat(lang(), { weekday }).format(parseDayStart(day)).replace(".", ""));
  const value = days.find(({ day }) => day === shown);
  return (
    <div class="numeros-semana">
      <p>
        {t("stats.chart")}
        {value && <b aria-hidden="true">{durationLabel(value.agentMs)}</b>}
      </p>
      <ol>
        {days.map(({ day, agentMs }) => (
          <li
            key={day}
            tabIndex={0}
            class={day === today ? "is-hoje" : undefined}
            aria-label={`${name(day, "long")}: ${durationLabel(agentMs)}`}
            style={{ "--alto": most > 0 ? agentMs / most : 0 }}
            onPointerEnter={() => setShown(day)}
            onPointerLeave={() => setShown(null)}
            onFocus={() => setShown(day)}
            onBlur={() => setShown(null)}
          >
            <i class={agentMs > 0 ? undefined : "is-vazio"} />
            {name(day, "short")}
          </li>
        ))}
      </ol>
    </div>
  );
}

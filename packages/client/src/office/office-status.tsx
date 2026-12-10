import { t } from "../i18n";
/**
 * O rótulo do alto à esquerda do escritório (spec 8): quem está aqui e quantas pessoas estão online. O "N online" é o botão
 * que abre a lista "Quem está aqui" (#62).
 */
export function OfficeStatus({ name, online, peopleOpen, onTogglePeople }: { name: string; online: number; peopleOpen: boolean; onTogglePeople(): void }) {
  return (
    <p class="office-status">
      <span class="who">{name}</span> ·{" "}
      <button type="button" class="office-online" aria-expanded={peopleOpen} aria-haspopup="dialog" onClick={onTogglePeople}>
        {online === 1 ? t("office.onlineOne") : t("office.onlineMany", { count: online })}
      </button>
    </p>
  );
}

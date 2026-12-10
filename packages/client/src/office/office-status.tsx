import { t } from "../i18n";
/**
 * O rótulo do alto à esquerda do escritório (spec 8): quem está aqui e quantas pessoas estão online. O "N online" é o botão
 * que abre a lista "Quem está aqui" (#62).
 */
/** `disabled`: escolhendo a mesa ao entrar (#68), ainda fora do escritório, o painel de pessoas não abre. */
export function OfficeStatus({ name, online, peopleOpen, onTogglePeople, disabled = false }: { name: string; online: number; peopleOpen: boolean; onTogglePeople(): void; disabled?: boolean }) {
  return (
    <p class="office-status">
      <span class="who">{name}</span> ·{" "}
      <button type="button" class="office-online" aria-expanded={peopleOpen} aria-haspopup="dialog" onClick={onTogglePeople} disabled={disabled}>
        {online === 0 ? t("office.onlineNone") : online === 1 ? t("office.onlineOne") : t("office.onlineMany", { count: online })}
      </button>
    </p>
  );
}

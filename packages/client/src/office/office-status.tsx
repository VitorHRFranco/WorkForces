import { t } from "../i18n";
/** O rótulo do alto à esquerda do escritório (spec 8): quem está aqui e quantas pessoas estão online. */
export function OfficeStatus({ name, online }: { name: string; online: number }) {
  return (
    <p class="office-status">
      <span class="who">{name}</span> · {online === 1 ? t("office.onlineOne") : t("office.onlineMany", { count: online })}
    </p>
  );
}

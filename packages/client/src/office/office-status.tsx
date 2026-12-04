/** O rótulo do alto à esquerda do escritório (spec 8): quem está aqui e quantas pessoas estão online. */
export function OfficeStatus({ name, online }: { name: string; online: number }) {
  return (
    <p class="office-status">
      <span class="who">{name}</span> · {online === 1 ? "1 pessoa online" : `${online} pessoas online`}
    </p>
  );
}

/**
 * As cores dos nomes no chat (#98): legíveis no fundo escuro dele, e nenhuma perto do lilás da @menção. Na ordem em que
 * saem, vizinhas são bem diferentes.
 */
export const NAME_COLORS = ["#ffe24a", "#5cd6e6", "#ff8578", "#7fdc8a", "#ff9ac2", "#8fb4ff", "#ffae55", "#45d6a5", "#dcc49a", "#c3e05a"] as const;

/** A cor do nome da pessoa: sai do id dela no escritório, então é a mesma para todos e não muda ao reabrir o app. */
export function nameColor(userId: number): string {
  return NAME_COLORS[userId % NAME_COLORS.length]!;
}

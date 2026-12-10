import { Occupancy, officeFull } from "@workforces/protocol";

/**
 * A tela de entrar troca o formulário pelo aviso "Escritório cheio" (#70)? Só com a lotação coerente dizendo que não há
 * mesa livre, fora do escritório deste computador e para quem não tem conta lembrada ali. Sem sessão o app não sabe se
 * uma conta tem mesa: quem tem e entra de outro computador usa "Já tenho mesa aqui". A recusa 4010 continua valendo.
 */
export function fullGate(office: { hosted: boolean; userName: string | null; knownAccount?: boolean }, occupancy: unknown): "full" | "open" {
  const parsed = Occupancy.safeParse(occupancy);
  if (!parsed.success || !officeFull(parsed.data)) return "open";
  return office.hosted || office.userName !== null || office.knownAccount === true ? "open" : "full";
}

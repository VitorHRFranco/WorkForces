import { AI_NAMES, AiId } from "@workforces/protocol";
import { Aviso } from "./aviso";
import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { AiIcon } from "./ai-icons";
import { Minis, StackButton, StackRow } from "./corner-stack";
import { spawnErrorText } from "./spawn-text";
import { t } from "../i18n";

interface SpawnStatus {
  state: "pending" | "ok" | "error";
  text: string;
}

const STATUS_MS = 8_000;

/**
 * "Chamar agente" na pilha do canto (spec 8 e 12): o post-it amarelo abre os minis das IAs. Cada um abre na hora o seletor de pastas
 * do sistema, no processo principal; a página nunca vê o caminho, só o resultado e o apelido. Qual menu está aberto vem da página.
 */
export function AgentMenu({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const [status, setStatus] = useState<SpawnStatus | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const show = (next: SpawnStatus | null) => {
    if (timer.current) clearTimeout(timer.current);
    setStatus(next);
    if (next && next.state !== "pending") timer.current = setTimeout(() => setStatus(null), STATUS_MS);
  };

  const call = async (ai: AiId) => {
    // Com o seletor aberto (o aviso "escolha a pasta…" na tela), outro clique não manda nada.
    if (status?.state === "pending") return;
    onClose();
    show({ state: "pending", text: t("office.pickFolder", { ai: AI_NAMES[ai] }) });
    try {
      const outcome = await bridge.agents.pickAndSpawn(ai);
      if (outcome.status === "opened") show({ state: "ok", text: t("office.agentOpened", { alias: outcome.alias }) });
      else if (outcome.status === "cancelled") show(null);
      else if (outcome.status === "folder-error") show({ state: "error", text: outcome.message });
      else show({ state: "error", text: spawnErrorText(outcome.error) });
    } catch {
      show({ state: "error", text: spawnErrorText("spawn-failed") });
    }
  };

  return (
    <StackRow>
      {open && (
        <Minis label={t("office.callAgent")}>
          {AiId.options.map((ai) => (
            <StackButton key={ai} mini paper={ai} label={AI_NAMES[ai]} onClick={() => void call(ai)}>
              <AiIcon ai={ai} />
            </StackButton>
          ))}
        </Minis>
      )}
      <StackButton paper="amarelo" icon="robo" label={t("office.callAgent")} open={open} onClick={onToggle} />
      {status && (
        <Aviso tone={status.state}>{status.text}</Aviso>
      )}
    </StackRow>
  );
}

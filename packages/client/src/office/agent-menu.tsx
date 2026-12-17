import { AI_NAMES, AiId, type InstalledAis } from "@workforces/protocol";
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
  /** null: ainda não se sabe (ou não deu para saber), e nenhum botão fica apagado. */
  const [installed, setInstalled] = useState<InstalledAis | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const search = async (): Promise<InstalledAis | null> => {
    const found = await bridge.agents.installed().catch(() => null);
    setInstalled(found);
    return found;
  };
  // Ao entrar, e de novo a cada vez que o menu abre: o que foi instalado (ou tirado) no meio do caminho aparece sozinho.
  useEffect(() => void search(), [open]);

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

  /** O clique numa IA que não foi encontrada: procura de novo, e o botão volta a funcionar se ela já estiver instalada. */
  const lookAgain = async (ai: AiId) => {
    if (status?.state === "pending") return;
    show({ state: "pending", text: t("office.aiSearching", { ai: AI_NAMES[ai] }) });
    const found = await search();
    if (found === null) show(null);
    else if (found[ai]) show({ state: "ok", text: t("office.aiFound", { ai: AI_NAMES[ai] }) });
    else show({ state: "error", text: spawnErrorText(`no-${ai}`) });
  };

  return (
    <StackRow>
      {open && (
        <Minis label={t("office.callAgent")}>
          {AiId.options.map((ai) => {
            const missing = installed?.[ai] === false;
            return (
              <StackButton
                key={ai}
                mini
                paper={ai}
                label={AI_NAMES[ai]}
                missing={missing ? t("office.aiMissing") : undefined}
                onClick={() => void (missing ? lookAgain(ai) : call(ai))}
              >
                <AiIcon ai={ai} />
              </StackButton>
            );
          })}
        </Minis>
      )}
      <StackButton paper="amarelo" icon="robo" label={t("office.callAgent")} open={open} onClick={onToggle} />
      {status && (
        <Aviso tone={status.state}>{status.text}</Aviso>
      )}
    </StackRow>
  );
}

import type { FolderInfo } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { AiIcon } from "./ai-icons";
import { Minis, StackButton, StackRow } from "./corner-stack";
import { FoldersModal } from "./folders-modal";
import { spawnErrorText } from "./spawn-text";

interface SpawnStatus {
  state: "pending" | "ok" | "error";
  text: string;
}

const STATUS_MS = 8_000;

/**
 * "Chamar agente" na pilha do canto (spec 8): o post-it amarelo abre os minis das IAs e, até a #34, a lista das pastas liberadas.
 * Qual menu está aberto vem da página (só um por vez). `onModalChange` avisa a página quando o modal das pastas abre e fecha,
 * para as teclas não irem ao jogo enquanto ele está aberto.
 */
export function AgentMenu({ open, onToggle, onClose, onModalChange }: { open: boolean; onToggle: () => void; onClose: () => void; onModalChange: (open: boolean) => void }) {
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [status, setStatus] = useState<SpawnStatus | null>(null);
  const [foldersModal, setFoldersModal] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Também avisa ao desmontar com o modal aberto: o teclado volta ao jogo.
  useEffect(() => {
    if (!foldersModal) return;
    onModalChange(true);
    return () => onModalChange(false);
  }, [foldersModal]);

  useEffect(() => {
    if (open) bridge.folders.list().then(setFolders, () => setFolders([]));
  }, [open]);

  const show = (next: SpawnStatus) => {
    if (timer.current) clearTimeout(timer.current);
    setStatus(next);
    if (next.state !== "pending") timer.current = setTimeout(() => setStatus(null), STATUS_MS);
  };

  const spawn = async (alias: string) => {
    onClose();
    show({ state: "pending", text: `abrindo ${alias}…` });
    try {
      const outcome = await bridge.agents.spawn(alias);
      if (outcome.ok) show({ state: "ok", text: `${alias} aberto: a janela fica minimizada na barra de tarefas` });
      else show({ state: "error", text: spawnErrorText(outcome.error) });
    } catch {
      show({ state: "error", text: spawnErrorText("spawn-failed") });
    }
  };

  const openFolders = () => {
    onClose();
    setFoldersModal(true);
  };

  // Como os outros modais da página: o campo com foco sai antes, senão a página continua achando que alguém digita.
  const closeFolders = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    setFoldersModal(false);
  };

  return (
    <StackRow>
      {open && (
        <Minis label="Chamar agente">
          <div class="agent-folders">
            <ul>
              {folders.length === 0 && <li class="agent-menu-hint">Escolha uma pasta para abrir o Claude: libere uma em Pastas…</li>}
              {folders.map((folder) => (
                <li key={folder.alias}>
                  <button type="button" disabled={!folder.exists} onClick={() => spawn(folder.alias)}>
                    {folder.alias}
                    {!folder.exists && " (não existe mais)"}
                  </button>
                </li>
              ))}
              <li>
                <button type="button" onClick={openFolders}>
                  Pastas…
                </button>
              </li>
            </ul>
          </div>
          <StackButton mini paper="claude" label="Claude" class="wf-d0">
            <AiIcon ai="claude" />
          </StackButton>
          <StackButton mini paper="codex" label="Codex" hint="em breve" disabled class="wf-d1">
            <AiIcon ai="codex" />
          </StackButton>
          <StackButton mini paper="gemini" label="Gemini" hint="em breve" disabled class="wf-d2">
            <AiIcon ai="gemini" />
          </StackButton>
        </Minis>
      )}
      <StackButton paper="amarelo" icon="robo" label="Chamar agente" open={open} onClick={onToggle} />
      {status && (
        <p class={`wf-aviso ${status.state}`} role="status">
          {status.text}
        </p>
      )}
      {foldersModal && <FoldersModal onClose={closeFolders} />}
    </StackRow>
  );
}

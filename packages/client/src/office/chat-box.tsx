import type { ChatEntry } from "@workforces/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { isTypingTarget } from "../game/typing";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { chatDraft, countUnread, formatChatTime, unreadLabel } from "./chat-format";
import { t } from "../i18n";

const lastId = (messages: readonly ChatEntry[]): number | null => messages.at(-1)?.id ?? null;

/**
 * Chat do escritório (spec 8): fechado, é um post-it verde no canto inferior esquerdo, com o selo das não lidas; aberto, um painel
 * por cima. Enter (fora de um campo, sem modal) abre e foca o campo; Esc no campo fecha e devolve as setas ao jogo. Texto puro, sem links.
 * `onOpen` avisa a página, que fecha o menu da pilha (o Enter não passa pelo clique fora).
 */
export function ChatBox({
  messages,
  onSend,
  onOpen,
  onTypingInput,
}: {
  messages: ChatEntry[];
  onSend: (text: string) => boolean;
  onOpen?: () => void;
  /** O campo mudou (foco, texto, enviado, fechado): a página decide se a pessoa está digitando (#57). */
  onTypingInput?: (focused: boolean, draft: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLOListElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  // Quem entra não vê selo pelo que aconteceu antes: o histórico que já veio conta como visto.
  const [seenId, setSeenId] = useState<number | null>(() => lastId(messages));
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  const show = () => {
    setOpen(true);
    onOpenRef.current?.();
  };

  const hide = () => {
    input.current?.blur();
    setOpen(false);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || isTypingTarget(document.activeElement as HTMLElement | null)) return;
      if (document.activeElement instanceof HTMLButtonElement) return; // Enter num botão focado aciona o botão
      if (document.querySelector(".modal")) return;
      event.preventDefault();
      show();
      input.current?.focus(); // já aberto: só foca; fechado, o efeito abaixo foca depois de abrir
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Ao abrir, o foco vai para o campo junto com o render (antes da próxima tecla): quem digita logo depois do Enter não perde letras.
  useLayoutEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  // Aberto, o visto acompanha a última mensagem; fechado, fica parado e as novas viram selo.
  useEffect(() => {
    if (open) setSeenId(lastId(messages));
  }, [open, messages]);

  // O OfficeState troca o array a cada mensagem; o tamanho para em 200.
  useEffect(() => {
    const element = log.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, open]);

  const submit = (event: Event) => {
    event.preventDefault();
    const text = chatDraft(draft);
    if (!text) return;
    if (onSend(text)) {
      setDraft("");
      setWarning(null);
      onTypingInput?.(true, "");
    } else {
      setWarning(t("chat.notSent"));
    }
  };

  const unread = open ? 0 : countUnread(messages, seenId);

  return (
    <>
      {open && (
        <section class="chat" aria-label={t("chat.region")}>
          <header class="chat-head">
            <h2 class="wf-titulo">{t("chat.title")}</h2>
            <PostIt paper="escuro-2" size="pequeno" class="chat-close" label={t("chat.close")} onClick={hide}>
              <Icon name="fechar" size={16} />
            </PostIt>
          </header>
          <ol class="chat-log" ref={log}>
            {messages.map((message) => (
              <li key={message.id}>
                <time>{formatChatTime(message.at)}</time>
                <strong>{message.name}</strong> {message.text}
              </li>
            ))}
          </ol>
          <form onSubmit={submit}>
            <input
              ref={input}
              value={draft}
              maxLength={1000}
              placeholder={t("chat.placeholder")}
              aria-label={t("chat.input")}
              onInput={(event) => {
                setDraft(event.currentTarget.value);
                onTypingInput?.(true, event.currentTarget.value);
              }}
              onFocus={() => onTypingInput?.(true, draft)}
              onBlur={() => onTypingInput?.(false, draft)}
              onKeyDown={(event) => {
                // As teclas são do campo: o jogo (que escuta a janela) não as vê, nem para travar o espaço antes de o foco chegar a ele.
                event.stopPropagation();
                if (event.key === "Escape") hide();
              }}
            />
          </form>
          {warning && (
            <p class="error" role="alert">
              {warning}
            </p>
          )}
        </section>
      )}
      <div class="chat-corner">
        <PostIt paper="verde" size="grande" class={open ? "chat-button is-chosen" : "chat-button"} label={t("chat.region")} aria-expanded={open} onClick={() => (open ? hide() : show())}>
          <Icon name="chat" size={30} />
        </PostIt>
        {unread > 0 && (
          <span class="wf-selo" role="status" aria-label={unread === 1 ? t("chat.unreadOne") : t("chat.unreadMany", { count: unread })}>
            {unreadLabel(unread)}
          </span>
        )}
      </div>
    </>
  );
}

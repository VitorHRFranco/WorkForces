import { REACTIONS, type ChatEntry, type Reaction } from "@workforces/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { isTypingTarget } from "../game/typing";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { chatDraft, countUnread, formatChatTime, msUntilNextDay, unreadLabel } from "./chat-format";
import { completeMention, splitMentions, suggestNames } from "./mention";
import { t } from "../i18n";

const lastId = (messages: readonly ChatEntry[]): number | null => messages.at(-1)?.id ?? null;

/** Id da lista de sugestões de @menção, para o campo apontar para ela (aria-controls, #64). Há um chat só por página. */
const SUGGESTIONS_ID = "chat-sugestoes";

/**
 * Chat do escritório (spec 8): fechado, é um post-it verde no canto inferior esquerdo, com o selo das não lidas; aberto, um painel
 * por cima. Enter (fora de um campo, sem modal) abre e foca o campo; Esc no campo fecha e devolve as setas ao jogo. Texto puro, sem links.
 * `onOpen` avisa a página, que fecha o menu da pilha (o Enter não passa pelo clique fora).
 */

export function ChatBox({
  messages,
  myName,
  names,
  onSend,
  onOpen,
  onOpenChange,
  onTypingInput,
  onReact,
}: {
  messages: ChatEntry[];
  myName: string | null;
  names: readonly string[];
  onSend: (text: string) => boolean;
  onOpen?: () => void;
  /** Avisa a página quando o chat abre ou fecha, para o aviso de menção (#61). */
  onOpenChange?: (open: boolean) => void;
  /** O campo mudou (foco, texto, enviado, fechado): a página decide se a pessoa está digitando (#57). */
  onTypingInput?: (focused: boolean, draft: string) => void;
  /** Reações rápidas acima do campo (#59): ausente quando o servidor não anunciou `FEATURE_REACTIONS`. */
  onReact?: (reaction: Reaction) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLOListElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [warning, setWarning] = useState<string | null>(null);
  // Quem entra não vê selo pelo que aconteceu antes: o histórico que já veio conta como visto.
  const [seenId, setSeenId] = useState<number | null>(() => lastId(messages));
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const show = () => {
    setOpen(true);
    onOpenRef.current?.();
    onOpenChangeRef.current?.(true);
  };

  const hide = () => {
    input.current?.blur();
    setOpen(false);
    setDismissed(false);
    setActiveSuggestion(0);
    onOpenChangeRef.current?.(false);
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

  // O "hoje" das horas: na meia-noite muda, e as mensagens de ontem ganham a data mesmo com o chat parado (#64).
  const [today, setToday] = useState(() => Date.now());
  useEffect(() => {
    const timer = setTimeout(() => setToday(Date.now()), msUntilNextDay(today) + 1_000);
    return () => clearTimeout(timer);
  }, [today]);

  const suggestions = open && !dismissed ? suggestNames(draft, caret, names, myName ?? "") : null;
  const chosenIndex = suggestions ? Math.min(activeSuggestion, suggestions.names.length - 1) : 0;

  const applySuggestion = (name: string) => {
    if (!suggestions) return;
    const pos = input.current?.selectionStart ?? caret;
    const completed = completeMention(draft, suggestions.start, pos, name);
    setDraft(completed.text);
    setCaret(completed.caret);
    setActiveSuggestion(0);
    setDismissed(false);
    onTypingInput?.(true, completed.text);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(completed.caret, completed.caret);
    });
  };

  const syncCaret = (element: HTMLInputElement) => {
    const nextCaret = element.selectionStart ?? element.value.length;
    setCaret(nextCaret);
    if (dismissed && suggestNames(element.value, nextCaret, names, myName ?? "") === null) {
      setDismissed(false);
    }
  };

  const submit = (event: Event) => {
    event.preventDefault();
    const text = chatDraft(draft);
    if (!text) return;
    if (onSend(text)) {
      setDraft("");
      setCaret(0);
      setActiveSuggestion(0);
      setDismissed(false);
      setWarning(null);
      onTypingInput?.(true, "");
    } else {
      setWarning(t("chat.notSent"));
    }
  };

  const unread = open ? 0 : countUnread(messages, seenId);
  const myLower = myName?.toLocaleLowerCase() ?? null;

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
            {messages.map((message) => {
              const parts = splitMentions(message.text, names);
              const mentionsMe = myLower !== null && parts.some((part) => part.kind === "mention" && part.name.toLocaleLowerCase() === myLower);
              return (
                <li key={message.id} class={mentionsMe ? "is-mencao" : undefined}>
                  <time>{formatChatTime(message.at, Math.max(today, message.at))}</time>
                  <strong>{message.name}</strong>{" "}
                  {parts.map((part, index) =>
                    part.kind === "mention" ? (
                      <mark key={index} class="chat-mention">
                        {part.text}
                      </mark>
                    ) : (
                      part.text
                    ),
                  )}
                </li>
              );
            })}
          </ol>
          {onReact && (
            <div class="chat-reactions" role="group" aria-label={t("reactions.label")}>
              {REACTIONS.map((id) => {
                const label = t(`reactions.${id}`);
                return (
                  <button
                    key={id}
                    type="button"
                    class="chat-reaction"
                    aria-label={label}
                    title={label}
                    // O clique não tira o foco do campo: o rascunho, o "digitando" e o Enter continuam com ele.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onReact(id)}
                  >
                    <img src={`/sprites/reactions/${id}.png`} alt="" width={18} height={18} />
                  </button>
                );
              })}
            </div>
          )}
          <form class="chat-form" onSubmit={submit}>
            {suggestions && (
              <ul id={SUGGESTIONS_ID} class="chat-sugestoes" role="listbox" aria-label={t("chat.suggestions")}>
                {suggestions.names.map((name, index) => (
                  <li
                    key={name}
                    id={`${SUGGESTIONS_ID}-${index}`}
                    role="option"
                    aria-selected={index === chosenIndex}
                    class={index === chosenIndex ? "is-ativo" : undefined}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      applySuggestion(name);
                    }}
                  >
                    @{name}
                  </li>
                ))}
              </ul>
            )}
            <input
              ref={input}
              value={draft}
              maxLength={1000}
              placeholder={t("chat.placeholder")}
              aria-label={t("chat.input")}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={suggestions !== null}
              aria-controls={suggestions ? SUGGESTIONS_ID : undefined}
              aria-activedescendant={suggestions ? `${SUGGESTIONS_ID}-${chosenIndex}` : undefined}
              onInput={(event) => {
                const value = event.currentTarget.value;
                setDraft(value);
                setCaret(event.currentTarget.selectionStart ?? value.length);
                setDismissed(false);
                setActiveSuggestion(0);
                onTypingInput?.(true, value);
              }}
              onKeyUp={(event) => {
                if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "Enter" || event.key === "Tab" || event.key === "Escape") return;
                syncCaret(event.currentTarget);
              }}
              onClick={(event) => syncCaret(event.currentTarget)}
              onFocus={() => onTypingInput?.(true, draft)}
              onBlur={() => onTypingInput?.(false, draft)}
              onKeyDown={(event) => {
                // As teclas são do campo: o jogo (que escuta a janela) não as vê, nem para travar o espaço antes de o foco chegar a ele.
                event.stopPropagation();
                // Durante a composição de um IME (japonês, chinês, IBus), Enter e setas são da janela de candidatos (#64).
                if (event.isComposing || event.keyCode === 229) return;
                if (suggestions) {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setActiveSuggestion((chosenIndex + 1) % suggestions.names.length);
                    return;
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setActiveSuggestion((chosenIndex - 1 + suggestions.names.length) % suggestions.names.length);
                    return;
                  }
                  if (event.key === "Tab" || event.key === "Enter") {
                    event.preventDefault();
                    const chosen = suggestions.names[chosenIndex];
                    if (chosen) applySuggestion(chosen);
                    return;
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setDismissed(true);
                    return;
                  }
                }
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

import { REACTIONS, type ChatEntry, type PrivateEntry, type Reaction } from "@workforces/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { uiSound } from "../audio/ui-sound";
import { isTypingTarget } from "../game/typing";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { chatDraft, countUnread, formatChatTime, msUntilNextDay, unreadLabel } from "./chat-format";
import { completeMention, splitMentions, suggestNames } from "./mention";
import { nameColor } from "./name-color";
import { chatTabs, type ChatTabId } from "./chat-tabs";
import { t } from "../i18n";

const lastId = (messages: readonly ChatEntry[]): number | null => messages.at(-1)?.id ?? null;

/** As conversas privadas (#76): ausente num servidor sem `FEATURE_PRIVATE_CHAT`, e aí o chat é só o geral. */
export interface ChatPrivates {
  conversations: ReadonlyMap<number, readonly PrivateEntry[]>;
  /** A conversa da sala em que você está (#78): com ela, a aba da sala aparece primeiro. null fora de uma sala. */
  room?: readonly ChatEntry[] | null;
  /** As abas privadas abertas, na ordem. */
  open: readonly number[];
  active: ChatTabId;
  onActivate(id: ChatTabId): void;
  onCloseTab(id: number): void;
  nameOf(personId: number): string;
  isOnline(personId: number): boolean;
  /** Clicou no nome de quem escreveu: abre a conversa com essa pessoa. */
  onPick(personId: number): void;
  myId: number;
  /** Cada número novo abre o chat (a página abriu uma conversa pelo painel de pessoas). */
  openNonce: number;
  /** Privada recusada (a pessoa saiu): o texto volta ao rascunho daquela aba, se ela não escreveu outro. */
  restore?: { tab: number; text: string; nonce: number } | null;
}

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
  onTab,
  onOpen,
  onOpenChange,
  onTypingInput,
  onReact,
  privates,
}: {
  messages: ChatEntry[];
  privates?: ChatPrivates;
  myName: string | null;
  names: readonly string[];
  onSend: (text: string) => boolean;
  /** O Tab no campo, sem menções para completar (#117). */
  onTab?: () => void;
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
  // Um rascunho por aba (#76): o que se escreve para uma pessoa nunca vai para o chat geral ao trocar de aba.
  const [drafts, setDrafts] = useState<ReadonlyMap<ChatTabId, string>>(() => new Map());
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [warning, setWarning] = useState<string | null>(null);
  const active: ChatTabId = privates?.active ?? "office";
  const draft = drafts.get(active) ?? "";
  const setDraft = (value: string) => setDrafts((current) => (current.get(active) === value ? current : new Map(current).set(active, value)));
  const room = privates?.room ?? null;
  const shown: readonly ChatEntry[] = active === "office" ? messages : active === "room" ? (room ?? []) : (privates?.conversations.get(active) ?? []);
  // Quem entra não vê selo pelo que aconteceu antes: o histórico que já veio conta como visto (de cada aba).
  const [seen, setSeen] = useState<ReadonlyMap<ChatTabId, number | null>>(() => {
    const initial = new Map<ChatTabId, number | null>([["office", lastId(messages)], ["room", lastId(privates?.room ?? [])]]);
    for (const [id, entries] of privates?.conversations ?? []) initial.set(id, lastId(entries));
    return initial;
  });
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const openRef = useRef(open);
  openRef.current = open;

  const show = () => {
    if (!openRef.current) uiSound.play("open");
    openRef.current = true;
    setOpen(true);
    onOpenRef.current?.();
    onOpenChangeRef.current?.(true);
  };

  const hide = () => {
    input.current?.blur();
    if (openRef.current) uiSound.play("close");
    openRef.current = false;
    setOpen(false);
    setDismissed(false);
    setActiveSuggestion(0);
    onOpenChangeRef.current?.(false);
  };

  // Junto com o render: num computador lento, o Enter apertado assim que o chat aparecia se perdia.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || isTypingTarget(document.activeElement as HTMLElement | null)) return;
      if (document.activeElement instanceof HTMLButtonElement) return; // Enter num botão focado aciona o botão
      // Decorando (#127), o chat fica escondido.
      if (document.querySelector(".modal, .decor-bandeja")) return;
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

  // Ids que recomeçaram (o servidor reiniciou e esqueceu tudo): o visto de cada aba volta para o que ela tem agora, e as
  // mensagens novas viram selo de novo.
  useEffect(() => {
    setSeen((current) => {
      let next: Map<ChatTabId, number | null> | null = null;
      const fix = (id: ChatTabId, entries: readonly ChatEntry[]) => {
        const seenId = current.get(id) ?? null;
        const last = lastId(entries);
        if (seenId !== null && (last === null || last < seenId)) (next ??= new Map(current)).set(id, last);
      };
      fix("office", messages);
      if (room) fix("room", room);
      for (const [id, entries] of privates?.conversations ?? []) fix(id, entries);
      return next ?? current;
    });
  }, [messages, room, privates?.conversations, privates?.conversations.size]);

  // Ao entrar numa sala (#78), a conversa que já estava lá conta como vista (como o histórico de quem entra no
  // escritório), e o leitor de tela ouve que o chat trocou de destino, nos dois sentidos.
  const inRoom = room !== null;
  const wasInRoom = useRef(inRoom);
  const [roomAnnounce, setRoomAnnounce] = useState("");
  useEffect(() => {
    if (inRoom === wasInRoom.current) return;
    wasInRoom.current = inRoom;
    if (inRoom) setSeen((current) => new Map(current).set("room", lastId(room ?? [])));
    setRoomAnnounce(t(inRoom ? "chat.roomNotice" : "chat.roomLeft"));
  }, [inRoom]);

  // Aberto, o visto da aba ativa acompanha a última mensagem; fechado (ou noutra aba), fica parado e as novas viram selo.
  useEffect(() => {
    if (!open) return;
    const last = lastId(shown);
    setSeen((current) => (current.get(active) === last && current.has(active) ? current : new Map(current).set(active, last)));
  }, [open, shown, active]);

  // O OfficeState troca o array a cada mensagem; o tamanho para em 200.
  useEffect(() => {
    const element = log.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [shown, open]);

  // A página pediu para abrir (uma conversa escolhida no painel de pessoas).
  const openNonce = privates?.openNonce ?? 0;
  useEffect(() => {
    if (openNonce === 0) return;
    show();
    // Já aberto, o `open` não muda: o foco vai ao campo aqui (e não fica no nome clicado).
    input.current?.focus();
  }, [openNonce]);

  const restore = privates?.restore ?? null;
  useEffect(() => {
    if (!restore) return;
    setDrafts((current) => (current.get(restore.tab) ? current : new Map(current).set(restore.tab, restore.text)));
  }, [restore?.nonce]);

  // Trocar de aba leva o cursor para o fim do rascunho dela.
  useEffect(() => {
    setCaret(draft.length);
  }, [active]);

  // O "digitando…" é do chat geral e do da sala (#78), cada um para quem lê: numa conversa privada ninguém mais vê.
  const onTypingRef = useRef(onTypingInput);
  onTypingRef.current = onTypingInput;
  const typingTab = active === "office" || active === "room";
  const typingInput = (focused: boolean, value: string) => onTypingRef.current?.(typingTab && focused, typingTab ? value : "");
  useEffect(() => {
    // Trocar de aba encerra o aviso da aba de antes (a página manda para o geral ou para a sala conforme a aba).
    onTypingRef.current?.(false, "");
    if (typingTab && open && document.activeElement === input.current) onTypingRef.current?.(true, draft);
  }, [active]);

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
    typingInput(true, completed.text);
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
    if (!text || awayName !== null) return;
    if (onSend(text)) {
      setDraft("");
      setCaret(0);
      setActiveSuggestion(0);
      setDismissed(false);
      setWarning(null);
      typingInput(true, "");
    } else {
      setWarning(t("chat.notSent"));
    }
  };

  const tabs = privates ? chatTabs({ office: messages, room, privates: privates.conversations, nameOf: privates.nameOf, isOnline: privates.isOnline }, privates.open, seen) : null;
  const unread = open ? 0 : tabs ? tabs.reduce((sum, tab) => sum + tab.unread, 0) : countUnread(messages, seen.get("office") ?? null);
  const myLower = myName?.toLocaleLowerCase() ?? null;
  /** A pessoa da aba ativa saiu do escritório: o histórico fica, o envio não. */
  const awayName = privates && typeof active === "number" && !privates.isOnline(active) ? privates.nameOf(active) : null;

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
          {privates && tabs && tabs.length > 1 && (
            <div class="chat-tabs" role="group" aria-label={t("chat.tabs")}>
              {tabs.map((tab) => (
                <span key={tab.id} class={`chat-tab${tab.id === active ? " is-ativa" : ""}${tab.offline ? " is-fora" : ""}`}>
                  <button type="button" class="chat-tab-button" aria-pressed={tab.id === active} onClick={() => privates.onActivate(tab.id)}>
                    <span class="chat-tab-nome">{tab.label}</span>
                    {tab.unread > 0 && tab.id !== active && (
                      <>
                        <span class="chat-tab-selo" aria-hidden="true">
                          {unreadLabel(tab.unread)}
                        </span>
                        <span class="sr-only">, {tab.unread === 1 ? t("chat.unreadOne") : t("chat.unreadMany", { count: tab.unread })}</span>
                      </>
                    )}
                  </button>
                  {typeof tab.id === "number" && (
                    <button type="button" class="chat-tab-close" aria-label={t("chat.closeTab", { name: tab.label })} title={t("chat.closeTab", { name: tab.label })} onClick={() => {
                        privates.onCloseTab(tab.id as number);
                        // O botão some com a aba: o foco vai ao campo, e não ao corpo da página.
                        requestAnimationFrame(() => input.current?.focus());
                      }}>
                      <Icon name="fechar" size={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
          {active === "room" && (
            <p id="chat-sala" class="chat-sala">
              {t("chat.roomNotice")}
            </p>
          )}
          <ol class="chat-log" ref={log}>
            {shown.map((message) => {
              const parts = splitMentions(message.text, names);
              const mentionsMe = myLower !== null && parts.some((part) => part.kind === "mention" && part.name.toLocaleLowerCase() === myLower);
              return (
                <li key={message.id} class={mentionsMe ? "is-mencao" : undefined}>
                  <time>{formatChatTime(message.at, Math.max(today, message.at))}</time>
                  {privates && message.fromId !== privates.myId && privates.isOnline(message.fromId) ? (
                    <button type="button" class="chat-name" style={{ color: nameColor(message.fromId) }} title={t("people.message", { name: message.name })} onClick={() => privates.onPick(message.fromId)}>
                      {message.name}
                    </button>
                  ) : (
                    <strong style={{ color: nameColor(message.fromId) }}>{message.name}</strong>
                  )}{" "}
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
          {onReact && active === "office" && (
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
              readOnly={awayName !== null}
              aria-disabled={awayName !== null ? "true" : undefined}
              aria-describedby={awayName !== null ? "chat-fora" : active === "room" ? "chat-sala" : undefined}
              placeholder={awayName !== null ? t("chat.personLeft", { name: awayName }) : t("chat.placeholder")}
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
                typingInput(true, value);
              }}
              onKeyUp={(event) => {
                if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "Enter" || event.key === "Tab" || event.key === "Escape") return;
                syncCaret(event.currentTarget);
              }}
              onClick={(event) => syncCaret(event.currentTarget)}
              onFocus={() => typingInput(true, draft)}
              onBlur={() => typingInput(false, draft)}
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
                // O foco e o texto ficam no campo: o Tab só mostra quem está online (#117).
                if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) {
                  event.preventDefault();
                  if (!event.shiftKey && !event.repeat) onTab?.();
                  return;
                }
                if (event.key === "Escape") hide();
              }}
            />
          </form>
          {awayName !== null && (
            <p id="chat-fora" class="chat-fora">
              {t("chat.personLeft", { name: awayName })}
            </p>
          )}
          {warning && (
            <p class="error" role="alert">
              {warning}
            </p>
          )}
        </section>
      )}
      <p class="sr-only" role="status">
        {roomAnnounce}
      </p>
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

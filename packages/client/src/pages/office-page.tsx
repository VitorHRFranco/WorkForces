import { parseOfficeMap, type Me, type OfficeMap } from "@workforces/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ApiError, api, errorText } from "../api";
import { bridge } from "../bridge";
import { cornerRight, topWidth } from "../game/camera";
import { ownDeskClicked } from "../game/desk-click";
import { GameView } from "../game/game-view";
import { MoveSender } from "../game/move-sender";
import type { OfficeSceneDeps } from "../game/office-scene";
import { isTypingTarget, useTyping } from "../game/typing";
import { OfficeConnection } from "../office/connection";
import { IpcSocket } from "../office/ipc-socket";
import { ChatBox } from "../office/chat-box";
import { CreditsModal } from "../credits/credits-modal";
import { AgentMenu } from "../office/agent-menu";
import { ComputersModal } from "../office/computers-modal";
import { CornerStack } from "../office/corner-stack";
import { CustomizeModal } from "../customize/customize-modal";
import { DeskPanel } from "../office/desk-panel";
import { InviteModal } from "../office/invite-modal";
import { menuAfterKey, menuAfterStackClick, toggleMenu, type OpenMenu } from "../office/menu-state";
import { OfficeState, useOfficeVersion } from "../office/office-state";
import { OfficeMenu } from "../office/office-menu";
import { OfficeStatus } from "../office/office-status";
import { OwnPanel } from "../office/own-panel";
import { sendProfileAppearance } from "../office/send-appearance";
import { watchTarget } from "../office/watch-target";
import type { TerminalHandle } from "../terminal/terminal-panel";
import { navigate } from "../router";
import { UpdateNotice } from "./update-notice";

interface LoadedMap {
  map: OfficeMap;
  json: unknown;
}

export function OfficePage() {
  const [me, setMe] = useState<Me | null>(null);
  const [office, setOffice] = useState<LoadedMap | null>(null);
  /** Por que o escritório não carregou (o 502 do processo principal diz o que fazer), ou null. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<"computers" | "invite" | "customize" | "credits" | null>(null);
  const modalRef = useRef(modal);
  modalRef.current = modal;
  /** O painel "Meus agentes" (com digitação) e se o terminal dele tem o foco. */
  const [ownOpen, setOwnOpen] = useState(false);
  const [ownFocused, setOwnFocused] = useState(false);
  /** Largura do palco, para a pilha do canto encostar no painel do terminal (o mesmo cálculo da câmera). */
  const [stageWidth, setStageWidth] = useState(0);
  const stageObserver = useRef<ResizeObserver | null>(null);
  /** Qual menu da pilha do canto está aberto (só um por vez). */
  const [menu, setMenu] = useState<OpenMenu>(null);
  const state = useMemo(() => new OfficeState(), []);
  useOfficeVersion(state);
  const connection = useRef<OfficeConnection | null>(null);
  const endedRef = useRef(false);
  const moves = useMemo(() => new MoveSender((move) => connection.current?.move(move.x, move.y, move.dir, move.moving) ?? false, () => performance.now()), []);
  const typing = useTyping();
  const [zone, setZone] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const terminal = useRef<TerminalHandle | null>(null);
  const watchingRef = useRef<string | null>(null);

  useEffect(() => {
    setLoadError(null);
    api.me().then(setMe, (failure: unknown) => {
      if (failure instanceof ApiError && failure.status === 401) navigate("/login", { replace: true });
      else setLoadError(errorText(failure));
    });
    api
      .map()
      .then((json) => setOffice({ map: parseOfficeMap(json), json }))
      .catch((failure: unknown) => setLoadError(errorText(failure)));
  }, [attempt]);

  useEffect(() => {
    if (!me) return;
    const end = (text: string) => {
      endedRef.current = true;
      setNotice(text);
    };
    const conn = new OfficeConnection({
      onMessage: (message) => {
        state.apply(message);
        if (message.type === "welcome") {
          // Depois de reconectar, o servidor não sabe onde o avatar está: manda a posição antes de voltar a assistir.
          moves.resend();
          if (watchingRef.current) conn.watch(watchingRef.current);
        } else if (message.type === "watchEnded" && message.agentId === watchingRef.current && message.reason === "left-zone") {
          setBlocked(message.agentId);
        } else if (
          message.type === "frame" &&
          message.agentId === watchingRef.current &&
          terminal.current?.agentId === message.agentId &&
          terminal.current.apply(message) === "gap"
        ) {
          // Só "gap" pede a tela de novo (o apply já espaça os pedidos).
          conn.watch(message.agentId);
        }
      },
      onStatus: (status) => {
        if (endedRef.current) return;
        setNotice(status === "reconnecting" ? "Reconectando ao escritório…" : null);
      },
      onEnd: (reason) => {
        if (reason === "unauthorized") navigate("/login", { replace: true });
        else if (reason === "outdated") end("Este app e o escritório estão em versões diferentes. Atualize o WorkForces ou peça para atualizarem o servidor.");
        else if (reason === "origin") end("O escritório recusou a conexão deste app. Volte aos escritórios e entre de novo.");
        else end("Você abriu este escritório em outro lugar. Volte aos escritórios para entrar de novo aqui.");
      },
    }, () => new IpcSocket(bridge.socket));
    connection.current = conn;
    let cancelled = false;
    // A aparência do perfil vai antes do socket, para o welcome já trazê-la; falha ou demora não seguram a entrada.
    void sendProfileAppearance({
      get: () => bridge.appearance.get(),
      put: (appearance) => api.setAppearance(appearance),
      log: (message) => console.warn(message),
    }).then(() => {
      if (!cancelled) conn.start();
    });
    return () => {
      cancelled = true;
      conn.stop();
      connection.current = null;
    };
  }, [me]);

  // Estável durante a vida da página: a cena lê o estado direto do OfficeState.
  const sceneDeps = useMemo<OfficeSceneDeps | null>(
    () =>
      office && {
        state,
        map: office.map,
        tiledJson: office.json,
        tilesUrl: `/map/${office.map.tilesetImage}`,
        onMove: (move) => moves.update(move),
        onZone: setZone,
        // Os deps são criados uma vez: o estado de agora vem de refs.
        onDeskClick: (point) => {
          if (modalRef.current === null && ownDeskClicked(office.map, point, state.me?.deskId ?? null)) setOwnOpen(true);
        },
      },
    [office],
  );

  // Ao trocar de mesa (ou sair de todas), recomeça: sem aba escolhida, sem recusa, painel não fechado.
  useEffect(() => {
    setSelected(null);
    setBlocked(null);
    setDismissed(null);
  }, [zone]);

  // Mesa fechada não abre o painel (spec 9, regra 3); se fechar durante a visita, o painel some.
  const zoneClosed = zone !== null && state.desks.get(zone)?.closed === true;
  // A própria mesa não abre o painel de visitante (o dono usa "Meus agentes"), e os dois painéis não aparecem juntos.
  const deskAgents =
    zone !== null && zone !== dismissed && zone !== state.me?.deskId && !zoneClosed && !ownOpen && !endedRef.current ? state.agentsAtDesk(zone) : [];
  const watched = watchTarget(deskAgents, selected);
  const isBlocked = watched !== null && blocked === watched;

  // Fixa a aba quando o painel abre: um agente novo na mesa não troca o terminal no meio da visita.
  useEffect(() => {
    if (selected === null && watched !== null) setSelected(watched);
  }, [selected, watched]);

  // O servidor só deixa de mandar quadros com `unwatch` (ou quando percebe que saímos da zona).
  useEffect(() => {
    const previous = watchingRef.current;
    watchingRef.current = isBlocked ? null : watched;
    if (previous !== null && watchingRef.current === null) connection.current?.unwatch();
  }, [watched, isBlocked]);

  // Botão clicado com o mouse não fica com o foco: o Enter seguinte abre o chat em vez de repetir o clique, e o Espaço não aperta
  // o botão de novo. Clique vindo do teclado (detail 0) mantém o foco; os modais cuidam do próprio foco.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.detail === 0) return;
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (button && !button.closest(".modal") && document.activeElement === button) button.blur();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  const startWatching = (agentId: string) => {
    moves.flush(); // a posição chega ao servidor antes do watch (regra de proximidade)
    connection.current?.watch(agentId);
  };

  // Os menus da pilha: um clique fora da pilha fecha; Esc fecha, menos com o foco num campo (ali o Esc é do campo).
  useEffect(() => {
    if (menu === null) return;
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest(".corner-stack"))) setMenu(null);
    };
    // Olha o alvo do evento, não o foco de depois: o Esc do chat tira o foco do campo antes de o evento chegar aqui.
    const onKey = (event: KeyboardEvent) => setMenu((current) => menuAfterKey(current, event.key, isTypingTarget(event.target as HTMLElement | null)));
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // O palco só existe depois de carregar: a ref de callback liga e desliga a medição junto com ele.
  const stageRef = useCallback((element: HTMLElement | null) => {
    stageObserver.current?.disconnect();
    stageObserver.current = null;
    if (!element) return;
    const observer = new ResizeObserver(() => setStageWidth(element.clientWidth));
    observer.observe(element);
    stageObserver.current = observer;
    setStageWidth(element.clientWidth);
  }, []);

  /** Um modal aberto pelo teclado a partir do menu Escritório: ao fechar, o foco volta ao "Escritório" (o mini sumiu com o menu). */
  const returnToOffice = useRef(false);
  const closeModal = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    setModal(null);
    if (returnToOffice.current) {
      returnToOffice.current = false;
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.corner-stack [aria-label="Escritório"]')?.focus());
    }
  };

  if (loadError !== null) {
    return (
      <div class="card">
        <p class="error" role="alert">
          {loadError}
        </p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          Tentar de novo
        </button>
        <button type="button" onClick={() => navigate("/")}>
          Voltar aos escritórios
        </button>
      </div>
    );
  }
  if (!me || !sceneDeps || !state.me) {
    return (
      <p class={notice ? "notice" : "loading"} role="status">
        {notice ?? "Carregando…"}
      </p>
    );
  }

  const myDesk = state.me.deskId === null ? undefined : state.desks.get(state.me.deskId);
  const panelOpen = ownOpen || deskAgents.length > 0;

  return (
    <div class="office">
      <main class="stage" ref={stageRef}>
        <GameView deps={sceneDeps} keyboardEnabled={!typing && !ownFocused && modal === null && !endedRef.current} panelOpen={panelOpen} />
        <div class="office-top" style={{ maxWidth: `${topWidth(stageWidth, panelOpen)}px` }}>
          <OfficeStatus name={me.name} online={state.players.size} />
          <UpdateNotice />
          {notice && (
            <p class="notice" role="status">
              {notice}
            </p>
          )}
          {state.me.deskId === null && (
            <p class="notice" role="status">
              Não há mesa livre para você: peça a quem administra o escritório para ampliar o mapa. Seus agentes não aparecem no mapa.
            </p>
          )}
        </div>
        <CornerStack
          right={cornerRight(stageWidth, panelOpen)}
          ownOpen={ownOpen}
          onToggleOwn={() => {
            setMenu(menuAfterStackClick(menu, "own"));
            setOwnOpen(!ownOpen);
          }}
          onCustomize={() => {
            setMenu(menuAfterStackClick(menu, "customize"));
            setModal("customize");
          }}
          agentMenu={<AgentMenu open={menu === "agent"} onToggle={() => setMenu(toggleMenu(menu, "agent"))} onClose={() => setMenu(null)} />}
          officeMenu={
            <OfficeMenu
              open={menu === "office"}
              onToggle={() => setMenu(toggleMenu(menu, "office"))}
              onClose={() => setMenu(null)}
              isAdmin={me.isAdmin}
              desk={myDesk ?? null}
              onInvite={() => setModal("invite")}
              onComputers={() => setModal("computers")}
              onCredits={() => setModal("credits")}
              onToggleDesk={() => myDesk && connection.current?.setDeskClosed(!myDesk.closed)}
              onLeave={() => navigate("/")}
              onKeyboardChoice={() => {
                returnToOffice.current = true;
              }}
            />
          }
        />
        {ownOpen && <OwnPanel onClose={() => setOwnOpen(false)} onFocusChange={setOwnFocused} />}
        {deskAgents.length > 0 && (
          <DeskPanel
            ownerName={state.desks.get(zone!)?.ownerName ?? null}
            agents={deskAgents}
            watched={watched}
            blocked={isBlocked}
            handle={terminal}
            onSelect={(agentId) => {
              setSelected(agentId);
              setBlocked(null);
            }}
            onReady={startWatching}
            onRetry={() => setBlocked(null)}
            onClose={() => setDismissed(zone)}
          />
        )}
        <ChatBox messages={state.chat} onSend={(text) => connection.current?.chat(text) ?? false} onOpen={() => setMenu(null)} />
      </main>
      {modal === "computers" && <ComputersModal onClose={closeModal} />}
      {modal === "invite" && <InviteModal onClose={closeModal} />}
      {modal === "credits" && <CreditsModal onClose={closeModal} />}
      {modal === "customize" && <CustomizeModal putOffice={(appearance) => api.setAppearance(appearance)} onClose={closeModal} />}
    </div>
  );
}

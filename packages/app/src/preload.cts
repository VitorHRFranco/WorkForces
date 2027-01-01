import electron = require("electron");
const { contextBridge, ipcRenderer } = electron;
import type { AppBridge, AppRoute, HostStatus, LocalAgentEvent, SideSocketEvent, SocketEvent, Lang, UpdateStatus, VoiceSocketEvent } from "@workforces/protocol";

// Preload com sandbox: só "electron" pode ser importado; os canais repetem os literais do main.ts.
const subscribe = <T extends unknown[]>(channel: string, listener: (...args: T) => void) => {
  const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => listener(...(args as T));
  ipcRenderer.on(channel, handler);
  return () => void ipcRenderer.off(channel, handler);
};

const bridge: AppBridge = {
  startup: () => ipcRenderer.invoke("app:startup"),
  onRoute: (listener) => subscribe<[AppRoute]>("app:route", listener),
  offices: {
    list: () => ipcRenderer.invoke("offices:list"),
    reachable: (id) => ipcRenderer.invoke("offices:reachable", id),
    open: (id) => ipcRenderer.invoke("offices:open", id),
    add: (address) => ipcRenderer.invoke("offices:add", address),
    forget: (id) => ipcRenderer.invoke("offices:forget", id),
    changeAddress: (id, address) => ipcRenderer.invoke("offices:changeAddress", id, address),
    current: () => ipcRenderer.invoke("offices:current"),
  },
  host: {
    status: () => ipcRenderer.invoke("host:status"),
    configure: (input) => ipcRenderer.invoke("host:configure", input),
    enter: () => ipcRenderer.invoke("host:enter"),
    stop: () => ipcRenderer.invoke("host:stop"),
    useAnotherPort: () => ipcRenderer.invoke("host:useAnotherPort"),
    remove: () => ipcRenderer.invoke("host:remove"),
    onStatus: (listener) => subscribe<[HostStatus]>("host:status", listener),
  },
  socket: {
    open: (id) => ipcRenderer.send("socket:open", id),
    send: (id, text) => ipcRenderer.send("socket:send", id, text),
    close: (id, code) => ipcRenderer.send("socket:close", id, code),
    onEvent: (listener) => subscribe<[number, SocketEvent]>("socket:event", listener),
  },
  voice: {
    open: (id) => ipcRenderer.send("voice:open", id),
    send: (id, packet) => ipcRenderer.send("voice:send", id, packet),
    close: (id) => ipcRenderer.send("voice:close", id),
    onEvent: (listener) => subscribe<[number, VoiceSocketEvent]>("voice:event", listener),
    ...(process.platform === "win32" ? { openMicSettings: () => ipcRenderer.send("voice:micSettings") } : {}),
  },
  screen: {
    picker: () => ipcRenderer.invoke("screen:picker"),
    sources: () => ipcRenderer.invoke("screen:sources"),
    hasSound: () => ipcRenderer.invoke("screen:hasSound"),
    // Só por um clique (ou tecla) de verdade na página, como o seletor de pastas.
    choose: (id, sound) =>
      (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive
        ? ipcRenderer.invoke("screen:choose", id, sound)
        : Promise.reject(new Error("argumento inválido")),
    sharing: (viewers) => ipcRenderer.send("screen:sharing", viewers),
    onStop: (listener) => subscribe<[boolean]>("screen:stop", listener),
    onMirror: (listener) => subscribe<[boolean]>("screen:mirror", listener),
    open: (id) => ipcRenderer.send("screen:open", id),
    send: (id, packet) => ipcRenderer.send("screen:send", id, packet),
    close: (id) => ipcRenderer.send("screen:close", id),
    onEvent: (listener) => subscribe<[number, SideSocketEvent]>("screen:event", listener),
  },
  update: {
    status: () => ipcRenderer.invoke("app:updateStatus"),
    onStatus: (listener) => subscribe<[UpdateStatus]>("app:update", listener),
    install: () => ipcRenderer.invoke("app:updateInstall"),
    check: () => ipcRenderer.send("app:updateCheck"),
  },
  news: {
    pending: () => ipcRenderer.invoke("app:newsPending"),
    seen: () => ipcRenderer.invoke("app:newsSeen"),
  },
  attention: {
    request: () => ipcRenderer.send("app:attentionRequest"),
    setBusy: (busy) => ipcRenderer.send("app:attentionBusy", busy),
    nudge: (name) => ipcRenderer.invoke("app:nudged", name),
    meeting: (name) => ipcRenderer.invoke("app:meetingInvited", name),
    knock: (name) => ipcRenderer.invoke("app:knocked", name),
    schedule: (alert) => ipcRenderer.invoke("app:scheduleAlert", alert),
    focusOver: () => ipcRenderer.invoke("app:focusOver"),
  },
  windowState: {
    onHidden: (listener) => subscribe<[boolean]>("app:windowHidden", listener),
    onFocus: (listener) => subscribe<[boolean]>("app:windowFocus", listener),
  },
  prefs: {
    agentAlerts: {
      get: () => ipcRenderer.invoke("app:agentAlertsGet"),
      set: (on) => ipcRenderer.invoke("app:agentAlertsSet", on),
    },
    sharePrs: {
      get: () => ipcRenderer.invoke("app:sharePrsGet"),
      set: (on) => ipcRenderer.invoke("app:sharePrsSet", on),
    },
    discord: {
      get: () => ipcRenderer.invoke("app:discordGet"),
      set: (on) => ipcRenderer.invoke("app:discordSet", on),
      ask: () => ipcRenderer.invoke("app:discordAsk"),
    },
    animations: {
      get: () => ipcRenderer.invoke("app:animationsGet"),
      set: (on) => ipcRenderer.invoke("app:animationsSet", on),
    },
    gpu: {
      get: () => ipcRenderer.invoke("app:gpuGet"),
      set: (on) => ipcRenderer.invoke("app:gpuSet", on),
    },
    zoom: {
      get: () => ipcRenderer.invoke("app:zoomGet"),
      set: (zoom) => ipcRenderer.invoke("app:zoomSet", zoom),
    },
    sounds: {
      get: () => ipcRenderer.invoke("app:soundsGet"),
      set: (prefs) => ipcRenderer.invoke("app:soundsSet", prefs),
    },
    music: {
      get: () => ipcRenderer.invoke("app:musicGet"),
      set: (prefs) => ipcRenderer.invoke("app:musicSet", prefs),
    },
    voice: {
      get: () => ipcRenderer.invoke("app:voiceGet"),
      set: (prefs) => ipcRenderer.invoke("app:voiceSet", prefs),
    },
  },
  appearance: {
    get: () => ipcRenderer.invoke("app:appearanceGet"),
    set: (appearance) => ipcRenderer.invoke("app:appearanceSet", appearance),
  },
  deskStyle: {
    get: () => ipcRenderer.invoke("app:deskStyleGet"),
    set: (style) => ipcRenderer.invoke("app:deskStyleSet", style),
  },
  robotStyle: {
    get: () => ipcRenderer.invoke("app:robotStyleGet"),
    set: (style) => ipcRenderer.invoke("app:robotStyleSet", style),
  },
  name: {
    get: () => ipcRenderer.invoke("app:nameGet"),
    set: (name) => ipcRenderer.invoke("app:nameSet", name),
  },
  language: {
    get: () => ipcRenderer.invoke("app:languageGet"),
    set: (lang) => ipcRenderer.invoke("app:languageSet", lang),
    onChanged: (listener) => subscribe<[Lang]>("app:languageChanged", listener),
  },
  agents: {
    spawn: (alias) => ipcRenderer.invoke("agents:spawn", alias),
    // O seletor de pastas só abre por um clique (ou tecla) de verdade na página, nunca por um script sozinho (spec 12).
    pickAndSpawn: (ai) =>
      // `userActivation` existe no Chromium do Electron; os tipos DOM deste tsconfig ainda não o conhecem.
      (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive
        ? ipcRenderer.invoke("agents:pickAndSpawn", ai)
        : Promise.reject(new Error("argumento inválido")),
    installed: () => ipcRenderer.invoke("agents:installed"),
    list: () => ipcRenderer.invoke("agents:list"),
    watch: (agentId) => ipcRenderer.send("agents:watch", agentId),
    seen: (agentId) => ipcRenderer.send("agents:seen", agentId),
    unwatch: (agentId) => ipcRenderer.send("agents:unwatch", agentId),
    input: (agentId, data, paste) => ipcRenderer.send("agents:input", agentId, data, paste),
    mouse: (agentId, mouse) => ipcRenderer.send("agents:mouse", agentId, mouse),
    share: (agentId, userId, name, appearance) => ipcRenderer.send("agents:share", agentId, userId, name, appearance),
    rename: (agentId, label) => ipcRenderer.invoke("agents:rename", agentId, label),
    quota: (agentId) => ipcRenderer.invoke("agents:quota", agentId),
    stop: (agentId) => ipcRenderer.invoke("agents:stop", agentId),
    ghState: () => ipcRenderer.invoke("agents:ghState"),
    // Mexem no GitHub em nome da pessoa (#120): só por um clique de verdade na página, como o seletor de pastas.
    mergePr: (agentId, pr) =>
      (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive
        ? ipcRenderer.invoke("agents:mergePr", agentId, pr.url, pr.head)
        : Promise.reject(new Error("argumento inválido")),
    approvePr: (url) =>
      (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive
        ? ipcRenderer.invoke("agents:approvePr", url)
        : Promise.reject(new Error("argumento inválido")),
    onEvent: (listener) => subscribe<[LocalAgentEvent]>("agents:event", listener),
  },
  history: {
    get: (day) => ipcRenderer.invoke("app:historyGet", day),
    days: () => ipcRenderer.invoke("app:historyDays"),
    onChange: (listener) => subscribe<[]>("app:historyChanged", listener),
  },
  diagnostic: { export: () => ipcRenderer.invoke("app:exportDiagnostic") },
  board: { saveImage: (bytes) => ipcRenderer.invoke("board:saveImage", bytes) },
  log: { error: (message) => ipcRenderer.send("app:pageLog", message) },
};

contextBridge.exposeInMainWorld("workforces", bridge);

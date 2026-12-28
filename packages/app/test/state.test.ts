import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OfficeStore, type SecretBox } from "../src/offices/store.js";
import { AppState } from "../src/state.js";
import { setAppLanguage } from "../src/i18n.js";

// Estes testes conferem as mensagens em português (o app segue o idioma escolhido; o padrão é o inglês).
setAppLanguage("pt-BR");

const box: SecretBox = {
  available: () => true,
  seal: (plain) => Buffer.from(`cofre:${plain}`).toString("base64"),
  open: (sealed) => {
    const text = Buffer.from(sealed, "base64").toString();
    if (!text.startsWith("cofre:")) throw new Error("não abre");
    return text.slice("cofre:".length);
  },
};

const LOCAL_HTTP = "http://localhost:4600";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-state-"));
  file = join(dir, "offices.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const fresh = () => new AppState(OfficeStore.load(file, box));

describe("AppState com o perfil que não grava (#19)", () => {
  it("o login que não gravou e o logout depois: a sessão sai também da memória do perfil", () => {
    const store = OfficeStore.load(file, box);
    const state = new AppState(store);
    state.add(LOCAL_HTTP);
    // Toda gravação falha: o arquivo temporário é uma pasta.
    mkdirSync(`${file}.tmp`);
    expect(() => state.applyAuth({ session: "s1", userName: "ana" })).toThrow();
    expect(state.current()).toMatchObject({ loggedIn: true, userName: "ana" });
    expect(() => state.applyAuth({ session: null, userName: null })).toThrow();
    expect(state.current()).toMatchObject({ loggedIn: false });
    expect(store.list().map((entry) => entry.session)).toEqual([null]);
  });
});

describe("AppState", () => {
  it("entrar por endereço abre a tela de entrar naquele escritório", () => {
    const state = fresh();
    expect(state.add(LOCAL_HTTP)).toEqual({ page: "login" });
    expect(state.current()).toEqual({ id: null, url: "http://localhost:4600", host: "localhost:4600", name: null, userName: null, loggedIn: false, sessionExpired: false, certificateChanged: false, hosted: false, knownAccount: false });
  });

  it("endereço salvo com certificado comum que agora apresenta um certificado próprio: também avisa (#42)", () => {
    const state = fresh();
    state.add("https://escritorio.exemplo");
    state.applyAuth({ session: "s1", userName: "ana" });
    state.add("https://escritorio.exemplo", { pin: "C".repeat(43), anchor: "PEM" });
    expect(state.current()).toMatchObject({ id: null, loggedIn: false, certificateChanged: true });
  });

  it("endereço salvo que agora apresenta outro certificado: é outro escritório, com o aviso, sem a sessão do antigo (#42)", () => {
    const state = fresh();
    const url = "https://192.168.0.10:4600";
    state.add(url, { pin: "A".repeat(43), anchor: "PEM-A" });
    state.applyAuth({ session: "s-antiga", userName: "ana" });
    expect(state.add(url, { pin: "A".repeat(43), anchor: "PEM-A" })).toEqual({ page: "login" });
    expect(state.current()!.certificateChanged).toBe(false);
    // Entrar de novo por IP e porta num escritório salvo com conta: o app conhece a conta ali (#70).
    expect(state.current()!.knownAccount).toBe(true);
    state.add(url, { pin: "B".repeat(43), anchor: "PEM-B" });
    expect(state.current()).toMatchObject({ id: null, loggedIn: false, certificateChanged: true, knownAccount: false });
    expect(state.target()).toEqual({ url, session: null, anchor: "PEM-B" });
    state.applyAuth({ session: "s-nova", userName: "ana" });
    const entries = OfficeStore.load(file, box).list();
    expect(entries.map((entry) => [entry.pin, entry.session])).toEqual([
      ["A".repeat(43), "s-antiga"],
      ["B".repeat(43), "s-nova"],
    ]);
  });

  it("endereço com pino guarda a âncora, e ela volta pelo alvo, pelo escritório dos agentes e pelo teste de rede", () => {
    const pin = "B".repeat(43);
    const state = fresh();
    state.add("https://192.168.0.10:4600", { pin, anchor: "PEM" });
    expect(state.target()).toEqual({ url: "https://192.168.0.10:4600", session: null, anchor: "PEM" });
    state.applyAuth({ session: "s1", userName: "ana" });
    const saved = state.list()[0]!;
    expect(OfficeStore.load(file, box).get(saved.id)).toMatchObject({ pin, anchor: "PEM" });
    expect(state.agentOffice()).toMatchObject({ anchor: "PEM" });
    expect(state.reachTarget(saved.id)).toEqual({ url: "https://192.168.0.10:4600", anchor: "PEM", session: "s1" });
    expect(state.reachTarget("nao-existe")).toBeNull();
    const next = fresh();
    next.startup();
    expect(next.target()!.anchor).toBe("PEM");
    expect(next.open(saved.id)).toEqual({ page: "office" });
    expect(next.target()!.anchor).toBe("PEM");
  });

  it("perfil corrompido abre a tela inicial com o aviso, em vez de uma lista vazia calada", () => {
    writeFileSync(file, "{oops");
    expect(fresh().startup()).toEqual({ page: "launcher", notice: "Não consegui ler os escritórios salvos. Guardei uma cópia em offices.json.bad." });
  });

  it("perfil que não pôde ser lido avisa o que fazer", () => {
    mkdirSync(file);
    expect(fresh().startup()).toEqual({
      page: "launcher",
      notice: "Não consegui ler os escritórios salvos. Feche outros programas que usem a pasta do WorkForces e abra o app de novo.",
    });
  });

  it("perfil novo abre a tela inicial sem aviso", () => {
    expect(fresh().startup()).toEqual({ page: "launcher" });
  });

  it("a lista e o escritório aberto levam o nome que o escritório informou", () => {
    const store = OfficeStore.load(file, box);
    const state = new AppState(store);
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    const id = state.list()[0]!.id;
    expect(state.list()[0]!.name).toBeNull();
    store.setName(id, "Loja");
    expect(state.list()[0]!.name).toBe("Loja");
    expect(state.current()!.name).toBe("Loja");
  });

  it("a sessão entregue no login salva o escritório e vira o último usado", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    expect(state.list()).toEqual([expect.objectContaining({ host: "localhost:4600", userName: "ana", loggedIn: true })]);
    const next = fresh();
    expect(next.startup()).toEqual({ page: "office" });
    expect(next.target()).toEqual({ url: "http://localhost:4600", session: "s1", anchor: null });
  });

  it("sessão recusada pelo servidor apaga a sessão e avisa no login", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    state.unauthorized();
    expect(state.current()).toMatchObject({ sessionExpired: true, loggedIn: false });
    expect(fresh().startup()).toEqual({ page: "launcher" });
  });

  it("expulsa ou banida (#71): a sessão sai, sem o aviso de sessão expirada", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    state.unauthorized(false);
    expect(state.current()).toMatchObject({ sessionExpired: false, loggedIn: false });
  });

  it("logout (cookie apagado) tira a sessão", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    state.applyAuth({ session: null, userName: null });
    expect(state.current()).toMatchObject({ loggedIn: false });
    expect(fresh().startup()).toEqual({ page: "launcher" });
  });

  it("Já tenho conta: endereço vira login; endereço ruim fica na tela inicial", () => {
    const state = fresh();
    expect(state.add("escritorio.exemplo")).toEqual({ page: "login" });
    expect(state.current()!.url).toBe("https://escritorio.exemplo");
    expect(state.add("http://10.0.0.5")).toMatchObject({ page: "launcher", notice: expect.any(String) });
  });

  it("esquecer o escritório aberto fecha ele", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    state.forget(state.current()!.id!);
    expect(state.current()).toBeNull();
    expect(state.target()).toBeNull();
  });

  it("trocar de escritório nunca leva a sessão do anterior", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    state.add("https://outro.exemplo", { pin: null, anchor: null });
    expect(state.target()).toEqual({ url: "https://outro.exemplo", session: null, anchor: null });
    state.applyAuth({ session: "s1", userName: "ana" });
    state.add("terceiro.exemplo");
    expect(state.target()).toEqual({ url: "https://terceiro.exemplo", session: null, anchor: null });
  });

  it("agentOffice só existe com escritório aberto e conta salva; saveBridgeToken grava na conta aberta", () => {
    const state = fresh();
    expect(state.agentOffice()).toBeNull();
    state.add(LOCAL_HTTP);
    expect(state.agentOffice()).toBeNull();
    state.applyAuth({ session: "s1", userName: "ana" });
    const office = state.agentOffice()!;
    expect(office).toMatchObject({ url: "http://localhost:4600", userName: "ana", session: "s1", bridgeToken: null });
    state.saveBridgeToken(office.id, "ponte");
    expect(state.agentOffice()).toMatchObject({ id: office.id, bridgeToken: "ponte" });
    const next = fresh();
    next.startup();
    expect(next.agentOffice()).toMatchObject({ bridgeToken: "ponte" });
  });

  it("escritório salvo sem nome de conta não abre agentes", () => {
    const entry = { id: "sem-nome", url: "http://localhost:4600", userName: null, session: null, bridgeToken: null };
    writeFileSync(file, JSON.stringify({ version: 1, lastUsed: null, offices: [entry] }));
    const state = fresh();
    state.open("sem-nome");
    expect(state.current()).toMatchObject({ id: "sem-nome", userName: null });
    expect(state.agentOffice()).toBeNull();
  });

  it("token criado para outro escritório vai para o id dele e não muda o aberto", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    const a = state.agentOffice()!;
    state.add("http://localhost:4700", { pin: null, anchor: null });
    state.applyAuth({ session: "s2", userName: "bia" });
    const b = state.agentOffice()!;
    state.saveBridgeToken(a.id, "token-de-a");
    expect(state.agentOffice()).toMatchObject({ id: b.id, bridgeToken: null });
    expect(OfficeStore.load(file, box).get(a.id)).toMatchObject({ bridgeToken: "token-de-a" });
    expect(OfficeStore.load(file, box).get(b.id)).toMatchObject({ bridgeToken: null });
  });
  describe("changeAddress", () => {
    const PIN = "C".repeat(43);
    /** Só o escritório com pino troca de endereço: o pino prova que o endereço novo é o mesmo escritório. */
    const saved = (state: AppState, server: string, name: string, pin: string | null = PIN) => {
      state.add(server, { pin, anchor: pin === null ? null : "PEM" });
      state.applyAuth({ session: `s-${name}`, userName: name });
      return state.agentOffice()!.id;
    };

    it("aceita endereço sem https:// e fecha o escritório trocado se era o aberto", () => {
      const state = fresh();
      const id = saved(state, "https://192.168.0.10:4600", "ana");
      expect(state.changeAddress(id, "192.168.0.20:4600")).toEqual({ ok: true });
      expect(state.list()[0]!.url).toBe("https://192.168.0.20:4600");
      expect(state.current()).toBeNull();
    });

    it("não fecha o aberto quando troca o endereço de outro", () => {
      const state = fresh();
      const a = saved(state, "https://192.168.0.10:4600", "ana");
      saved(state, "https://192.168.0.10:4700", "bia");
      expect(state.changeAddress(a, "192.168.0.20:4600")).toEqual({ ok: true });
      expect(state.current()).not.toBeNull();
    });

    it("recusa endereço inválido, duplicado e id sumido, com a mensagem de cada caso", () => {
      const state = fresh();
      const a = saved(state, "https://192.168.0.10:4600", "ana");
      saved(state, "https://192.168.0.10:4700", "ana");
      expect(state.changeAddress(a, "")).toEqual({ ok: false, error: expect.any(String) });
      expect(state.changeAddress(a, "https://192.168.0.10:4700")).toEqual({ ok: false, error: "Esse endereço já está salvo com a mesma conta. Esqueça um dos dois antes." });
      expect(state.changeAddress("nao-existe", "192.168.0.20:4600")).toEqual({ ok: false, error: "Esse escritório não está mais na lista." });
      expect(state.current()).not.toBeNull();
    });

    it("escritório sem pino não troca de endereço: manda entrar de novo, e o endereço fica", () => {
      const state = fresh();
      const id = saved(state, "https://escritorio.exemplo", "ana", null);
      expect(state.changeAddress(id, "https://golpe.exemplo")).toEqual({
        ok: false,
        error: "Esse escritório usa um certificado comum. Para mudar o endereço, entre de novo por “Entrar num escritório” com o endereço novo.",
      });
      expect(state.list()[0]!.url).toBe("https://escritorio.exemplo");
      expect(state.current()).not.toBeNull();
    });

    it("com pino, o endereço novo precisa ser https: o pino não vale em http", () => {
      const state = fresh();
      const id = saved(state, "https://192.168.0.10:4600", "ana");
      expect(state.changeAddress(id, "http://127.0.0.1:4600")).toEqual({ ok: false, error: "Use um endereço que comece com https://." });
      expect(state.list()[0]!.url).toBe("https://192.168.0.10:4600");
      expect(state.changeAddress(id, "https://127.0.0.1:4600")).toEqual({ ok: true });
      expect(state.list()[0]!.url).toBe("https://127.0.0.1:4600");
    });

    it("list diz quais escritórios têm pino", () => {
      const state = fresh();
      saved(state, "https://192.168.0.10:4600", "ana");
      saved(state, "https://escritorio.exemplo", "ana", null);
      expect(state.list().map((office) => [office.url, office.pinned])).toEqual([
        ["https://192.168.0.10:4600", true],
        ["https://escritorio.exemplo", false],
      ]);
    });
  });

  it("list diz qual escritório foi o último usado; sem último, nenhum", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.applyAuth({ session: "s1", userName: "ana" });
    state.add("http://localhost:4700", { pin: null, anchor: null });
    state.applyAuth({ session: "s2", userName: "bia" });
    expect(state.list().map((office) => [office.host, office.lastUsed])).toEqual([
      ["localhost:4600", false],
      ["localhost:4700", true],
    ]);
    const saved = JSON.parse(readFileSync(file, "utf8")) as { lastUsed: unknown };
    saved.lastUsed = null;
    writeFileSync(file, JSON.stringify(saved));
    expect(fresh().list().map((office) => office.lastUsed)).toEqual([false, false]);
  });

  it("close fecha o escritório aberto", () => {
    const state = fresh();
    state.add(LOCAL_HTTP);
    state.close();
    expect(state.current()).toBeNull();
    expect(state.target()).toBeNull();
  });

  describe("escritório deste computador", () => {
    const HOSTED_PIN = "H".repeat(43);
    const LOCAL = "https://127.0.0.1:4600";

    it("mesmo endereço, nome e conta com pinos diferentes: a lista leva o começo do pino para diferenciar (#17)", () => {
      const state = new AppState(OfficeStore.load(file, box));
      state.add(LOCAL, { pin: HOSTED_PIN, anchor: "PEM" });
      state.applyAuth({ session: "s1", userName: "ana" });
      state.add(LOCAL, { pin: "O".repeat(43), anchor: "OUTRA" });
      state.applyAuth({ session: "s2", userName: "ana" });
      expect(state.list().map((office) => office.pinHint)).toEqual(["HHHHHHHH", "OOOOOOOO"]);
      state.add("https://outro.exemplo", { pin: "Z".repeat(43), anchor: "Z" });
      state.applyAuth({ session: "s3", userName: "ana" });
      expect(state.list()[2]!.pinHint).toBeUndefined();
    });

    it("list marca hosted só na entrada com o pino do anfitrião, e findHosted dá o id dela", () => {
      let hostedPin: string | null = null;
      const state = new AppState(OfficeStore.load(file, box), () => hostedPin);
      state.add(LOCAL, { pin: HOSTED_PIN, anchor: "PEM" });
      state.applyAuth({ session: "s1", userName: "ana" });
      state.add("https://outro.exemplo", { pin: "O".repeat(43), anchor: "OUTRA" });
      state.applyAuth({ session: "s2", userName: "ana" });
      expect(state.list().map((office) => office.hosted)).toEqual([false, false]);
      expect(state.findHosted()).toBeNull();
      hostedPin = HOSTED_PIN;
      const list = state.list();
      expect(list.map((office) => [office.url, office.hosted])).toEqual([
        [LOCAL, true],
        ["https://outro.exemplo", false],
      ]);
      expect(state.findHosted()).toBe(list[0]!.id);
    });

    it("a entrada do anfitrião segue o endereço local de agora, mesmo que uma troca de porta anterior não tenha chegado nela", () => {
      const state = new AppState(OfficeStore.load(file, box), () => HOSTED_PIN);
      state.add(LOCAL, { pin: HOSTED_PIN, anchor: "PEM" });
      state.applyAuth({ session: "s1", userName: "ana" });
      // A porta passou de 4600 para 4602 (um "Usar outra porta" que gravou a porta e falhou ao ligar, e depois um ligar que deu certo).
      state.followHostedUrl("https://127.0.0.1:4602");
      expect(state.list().map((office) => office.url)).toEqual(["https://127.0.0.1:4602"]);
      // De novo, com o mesmo endereço: nada muda.
      state.followHostedUrl("https://127.0.0.1:4602");
      expect(OfficeStore.load(file, box).list().map((office) => office.url)).toEqual(["https://127.0.0.1:4602"]);
    });

    it("openPending leva ao login, com a âncora no alvo; o login salva a entrada com o pino", () => {
      const state = new AppState(OfficeStore.load(file, box), () => HOSTED_PIN);
      expect(state.openPending(LOCAL, HOSTED_PIN, "PEM")).toEqual({ page: "login" });
      expect(state.target()).toEqual({ url: LOCAL, session: null, anchor: "PEM" });
      expect(state.current()).toMatchObject({ hosted: true });
      expect(state.openIsHosted()).toBe(true);
      state.applyAuth({ session: "s1", userName: "ana" });
      expect(OfficeStore.load(file, box).list()).toEqual([expect.objectContaining({ url: LOCAL, pin: HOSTED_PIN, anchor: "PEM" })]);
      expect(state.findHosted()).toBe(state.current()!.id);
    });

    describe("forgetHosted, depois de apagar o escritório deste computador (#164)", () => {
      /** Duas contas no escritório deste computador e uma num de fora; o aberto é o último em que se entrou. */
      const withOffices = (last: "de fora" | "daqui") => {
        const state = new AppState(OfficeStore.load(file, box), () => HOSTED_PIN);
        const enter = (url: string, pin: string, userName: string) => {
          state.add(url, { pin, anchor: "PEM" });
          state.applyAuth({ session: `s-${userName}`, userName });
        };
        enter(LOCAL, HOSTED_PIN, "ana");
        if (last === "daqui") enter("https://outro.exemplo", "O".repeat(43), "ana-de-fora");
        enter(LOCAL, HOSTED_PIN, "teste");
        if (last === "de fora") enter("https://outro.exemplo", "O".repeat(43), "ana-de-fora");
        return state;
      };

      it("some com todas as contas dele, também no disco, e deixa os outros escritórios", () => {
        const state = withOffices("de fora");
        state.forgetHosted(HOSTED_PIN);
        expect(state.list().map((office) => office.userName)).toEqual(["ana-de-fora"]);
        expect(OfficeStore.load(file, box).list().map((office) => [office.userName, office.session])).toEqual([["ana-de-fora", "s-ana-de-fora"]]);
        expect(OfficeStore.load(file, box).lastUsed()?.userName).toBe("ana-de-fora");
        // O aberto era o de fora: continua aberto.
        expect(state.current()).toMatchObject({ userName: "ana-de-fora", loggedIn: true });
      });

      it("a gravação falhou: esquecer de novo grava, e as contas não voltam no próximo início", () => {
        const state = withOffices("daqui");
        mkdirSync(`${file}.tmp`);
        expect(() => state.forgetHosted(HOSTED_PIN)).toThrow();
        expect(OfficeStore.load(file, box).list()).toHaveLength(3);
        rmSync(`${file}.tmp`, { recursive: true });
        state.forgetHosted(HOSTED_PIN);
        expect(OfficeStore.load(file, box).list().map((office) => office.userName)).toEqual(["ana-de-fora"]);
      });

      it("fecha o escritório aberto quando é ele, salvo ou ainda na tela de entrar", () => {
        const state = withOffices("daqui");
        state.forgetHosted(HOSTED_PIN);
        expect(state.current()).toBeNull();
        expect(OfficeStore.load(file, box).lastUsed()).toBeNull();

        state.openPending(LOCAL, HOSTED_PIN, "PEM");
        state.forgetHosted(HOSTED_PIN);
        expect(state.current()).toBeNull();
      });
    });

    it("abrir o app com o escritório deste computador como último usado vai à tela inicial, não para dentro dele", () => {
      const state = new AppState(OfficeStore.load(file, box), () => HOSTED_PIN);
      state.add("https://outro.exemplo", { pin: "O".repeat(43), anchor: "OUTRA" });
      state.applyAuth({ session: "s2", userName: "ana" });
      state.add(LOCAL, { pin: HOSTED_PIN, anchor: "PEM" });
      state.applyAuth({ session: "s1", userName: "ana" });
      expect(new AppState(OfficeStore.load(file, box), () => HOSTED_PIN).startup()).toEqual({ page: "launcher" });
      expect(new AppState(OfficeStore.load(file, box), () => null).startup()).toEqual({ page: "office" });
    });
  });
});

describe("AppState.renameCurrent", () => {
  it("o escritório aberto passa a lembrar o nome novo, e devolve o nome de antes e os endereços para os agentes", () => {
    const state = fresh();
    state.add("https://escritorio.exemplo");
    state.applyAuth({ session: "s1", userName: "ana" });
    const id = state.current()!.id!;
    expect(state.renameCurrent("Chefe")).toEqual({ officeId: id, from: "ana", urls: ["https://escritorio.exemplo"] });
    expect(state.current()).toMatchObject({ userName: "Chefe", loggedIn: true });
    expect(OfficeStore.load(file, box).get(id)).toMatchObject({ userName: "Chefe", session: "s1" });
  });

  it("sem escritório salvo aberto, null", () => {
    expect(fresh().renameCurrent("Chefe")).toBeNull();
  });
});


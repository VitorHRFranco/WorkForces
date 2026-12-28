import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTO_DOWNLOADS, CHECK_EVERY_MS, CHECK_GAP_MS, FIRST_CHECK_MS, STALL_MS, restartToUpdate, startUpdates, takeResumeMark, updateFeed, writeResumeMark, type Updater } from "../src/update.js";

class FakeUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = false;
  checks = 0;
  downloads = 0;
  failNext = false;
  throwNext = false;
  hangNext = false;
  quitAndInstall = vi.fn();
  /** Como termina o download em andamento. */
  finish: () => void = () => {};
  fail: (error: Error) => void = () => {};
  checkForUpdates(): Promise<unknown> {
    this.checks++;
    if (this.throwNext) throw new Error("quebrou");
    if (this.hangNext) return new Promise(() => {});
    return this.failNext ? Promise.reject(new Error("sem rede")) : Promise.resolve(null);
  }
  downloadUpdate(): Promise<unknown> {
    this.downloads++;
    return new Promise((resolve, reject) => {
      this.finish = () => resolve([]);
      this.fail = reject;
    });
  }
}

const START = "atualização: verificando os Releases";
const DONE = "atualização: verificação terminou";
const MINUTE = 60_000;

describe("startUpdates", () => {
  let updater: FakeUpdater;
  const notify = vi.fn();
  const restart = vi.fn();
  const dropConnections = vi.fn();
  const log = vi.fn();
  const start = (options: { enabled?: boolean; download?: boolean } = {}) =>
    startUpdates({ updater: updater as unknown as Updater, enabled: true, notify, restart, dropConnections, log, ...options });
  const found = (version: string) => updater.emit("update-available", { version });
  const progress = (percent: number) => updater.emit("download-progress", { percent });
  /** Deixa correr as promessas pendentes, sem andar o relógio. */
  const settle = () => vi.advanceTimersByTimeAsync(0);
  /** Uma versão achada e baixada. */
  const ready = async (version: string) => {
    found(version);
    updater.finish();
    await settle();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    updater = new FakeUpdater();
    for (const mock of [notify, restart, dropConnections, log]) mock.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  describe("quando verifica", () => {
    it("desligado: nunca, nem quando a pessoa mexe no menu", async () => {
      const updates = start({ enabled: false });
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2);
      updates.check();
      updates.install();
      expect(updater.checks).toBe(0);
      expect(updates.status()).toBeNull();
    });

    it("ligado: 3 s depois de abrir e depois a cada 15 min; o download é do app, e a versão baixada entra ao sair", async () => {
      expect([FIRST_CHECK_MS, CHECK_EVERY_MS]).toEqual([3_000, 15 * MINUTE]);
      start();
      expect(updater.autoDownload).toBe(false);
      expect(updater.autoInstallOnAppQuit).toBe(true);
      expect(updater.checks).toBe(0);
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS);
      expect(updater.checks).toBe(1);
      // O começo e o fim de cada verificação vão ao log (o E2E do app instalado espera por eles), nunca à tela.
      expect(log.mock.calls.map(([line]) => line)).toEqual([START, DONE]);
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
      expect(updater.checks).toBe(2);
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
      expect(updater.checks).toBe(3);
      expect(notify).not.toHaveBeenCalled();
    });

    it("a pessoa mexe no menu: verifica se a última já tem 5 min, e a automática seguinte conta a partir daí", async () => {
      expect(CHECK_GAP_MS).toBe(5 * MINUTE);
      const updates = start();
      // Antes da primeira, nada: ela já vem em 3 s.
      updates.check();
      expect(updater.checks).toBe(0);
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS);
      await vi.advanceTimersByTimeAsync(MINUTE);
      updates.check();
      expect(updater.checks).toBe(1);
      await vi.advanceTimersByTimeAsync(4 * MINUTE);
      updates.check();
      expect(updater.checks).toBe(2);
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1);
      expect(updater.checks).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(updater.checks).toBe(3);
    });

    it("falhas só vão ao log e a próxima verificação acontece", async () => {
      const updates = start();
      updater.failNext = true;
      updater.emit("error", new Error("proxy"));
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS);
      expect(updater.checks).toBe(1);
      // A rotina (começo da verificação) é info; as falhas ficam sem nível (aviso).
      expect(log.mock.calls).toEqual([["atualização: proxy"], [START, "info"], ["atualização: verificação falhou: sem rede"]]);
      expect(notify).not.toHaveBeenCalled();
      expect(updates.status()).toBeNull();
      updater.failNext = false;
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
      expect(updater.checks).toBe(2);
      expect(log.mock.calls.at(-1)?.[0]).toBe(DONE);
    });

    it("erro síncrono do atualizador: também só vai ao log, e a próxima verificação acontece", async () => {
      start();
      updater.throwNext = true;
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS);
      expect(log.mock.calls.map(([line]) => line)).toEqual([START, "atualização: verificação falhou: quebrou"]);
      updater.throwNext = false;
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
      expect(updater.checks).toBe(2);
      expect(log.mock.calls.at(-1)?.[0]).toBe(DONE);
    });

    it("uma verificação que ficou sem resposta não trava as próximas: a seguinte derruba a conexão dela", async () => {
      start();
      updater.hangNext = true;
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS);
      expect(dropConnections).not.toHaveBeenCalled();
      updater.hangNext = false;
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
      expect(dropConnections).toHaveBeenCalledTimes(1);
      expect(updater.checks).toBe(2);
      // A que respondeu não deixa nada para derrubar.
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
      expect(dropConnections).toHaveBeenCalledTimes(1);
    });

    it("enquanto baixa ou reinicia, não verifica; depois, volta a verificar", async () => {
      const updates = start();
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS);
      found("0.7.0");
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2);
      updates.check();
      expect(updater.checks).toBe(1);
      updater.finish();
      await settle();
      updates.check();
      expect(updater.checks).toBe(2);
      updates.install();
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2);
      updates.check();
      expect(updater.checks).toBe(2);
      updates.restartFailed();
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
      expect(updater.checks).toBe(3);
    });

    it("stop: nenhuma verificação depois, e um download que termina não avisa mais ninguém", async () => {
      const updates = start();
      found("0.7.0");
      notify.mockClear();
      updates.stop();
      progress(50);
      updater.finish();
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2);
      updates.check();
      expect(updater.checks).toBe(0);
      expect(notify).not.toHaveBeenCalled();
    });
  });

  describe("a versão achada", () => {
    it("avisa na hora, já baixando", () => {
      const updates = start();
      found("0.7.0");
      expect(updater.downloads).toBe(1);
      expect(notify.mock.calls).toEqual([[{ version: "0.7.0", step: "downloading", percent: 0 }]]);
      expect(updates.status()).toEqual({ version: "0.7.0", step: "downloading", percent: 0 });
    });

    it("o progresso avisa por inteiro que muda, e pode recomeçar do zero", () => {
      start();
      found("0.7.0");
      notify.mockClear();
      for (const percent of [45.7, 45.9, NaN, 100, 3]) progress(percent);
      expect(notify.mock.calls.map(([status]) => status.percent)).toEqual([45, 100, 3]);
      expect(notify.mock.calls.every(([status]) => status.step === "downloading")).toBe(true);
    });

    it("terminou: fica pronta e espera o clique", async () => {
      start();
      await ready("0.7.0");
      expect(notify).toHaveBeenLastCalledWith({ version: "0.7.0", step: "ready", percent: 100 });
      expect(restart).not.toHaveBeenCalled();
    });

    it("achada de novo a mesma, já pronta: não baixa nem avisa outra vez", async () => {
      start();
      await ready("0.7.0");
      notify.mockClear();
      found("0.7.0");
      progress(10);
      expect(updater.downloads).toBe(1);
      expect(notify).not.toHaveBeenCalled();
    });

    it("o download parou no meio: 1 min sem progresso derruba a conexão, e a barra não fica parada", async () => {
      expect(STALL_MS).toBe(MINUTE);
      const updates = start();
      found("0.7.0");
      await vi.advanceTimersByTimeAsync(STALL_MS - 1);
      // Qualquer progresso conta, mesmo sem mudar o número inteiro.
      progress(0.2);
      await vi.advanceTimersByTimeAsync(STALL_MS - 1);
      expect(dropConnections).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(dropConnections).toHaveBeenCalledTimes(1);
      // Não adiantou (outra conexão no lugar também parou): derruba de novo.
      await vi.advanceTimersByTimeAsync(STALL_MS);
      expect(dropConnections).toHaveBeenCalledTimes(2);
      updater.fail(new Error("net::ERR_ABORTED"));
      await vi.advanceTimersByTimeAsync(STALL_MS * 2);
      expect(updates.status()).toMatchObject({ step: "downloadFailed" });
      expect(dropConnections).toHaveBeenCalledTimes(2);
    });

    it("pronta ou parado o app, o vigia do download não derruba mais nada", async () => {
      const updates = start();
      await ready("0.7.0");
      await vi.advanceTimersByTimeAsync(STALL_MS * 2);
      found("0.7.1");
      updates.stop();
      await vi.advanceTimersByTimeAsync(STALL_MS * 2);
      expect(dropConnections).not.toHaveBeenCalled();
    });

    it("saiu outra com uma pronta: baixa a nova, e o clique espera por ela", async () => {
      const updates = start();
      await ready("0.7.0");
      found("0.7.1");
      expect(updates.status()).toEqual({ version: "0.7.1", step: "downloading", percent: 0 });
      updates.install();
      expect(restart).not.toHaveBeenCalled();
      updater.finish();
      await settle();
      updates.install();
      expect(restart).toHaveBeenCalledTimes(1);
      expect(updates.status()).toMatchObject({ version: "0.7.1", step: "restarting" });
    });

    it("download: false: só verifica; não baixa, não instala ao sair e não avisa", () => {
      const updates = start({ download: false });
      expect(updater.autoDownload).toBe(false);
      expect(updater.autoInstallOnAppQuit).toBe(false);
      found("0.7.0");
      expect(updater.downloads).toBe(0);
      expect(notify).not.toHaveBeenCalled();
      expect(updates.status()).toBeNull();
    });
  });

  describe("o botão da barra", () => {
    it("com a versão pronta, reinicia uma vez só; baixando, não faz nada", async () => {
      const updates = start();
      updates.install();
      found("0.7.0");
      updates.install();
      expect(restart).not.toHaveBeenCalled();
      updater.finish();
      await settle();
      updates.install();
      updates.install();
      expect(restart).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenLastCalledWith({ version: "0.7.0", step: "restarting", percent: 100 });
    });

    it("clicado durante uma verificação que acha outra versão: segue com a que está pronta", async () => {
      const updates = start();
      await ready("0.7.0");
      updates.install();
      found("0.7.1");
      expect(updater.downloads).toBe(1);
      expect(updates.status()).toMatchObject({ version: "0.7.0", step: "restarting" });
    });

    it("o download falhou: a barra diz, e o clique tenta de novo", async () => {
      const updates = start();
      found("0.7.0");
      progress(60);
      updater.fail(new Error("caiu"));
      await settle();
      expect(notify).toHaveBeenLastCalledWith({ version: "0.7.0", step: "downloadFailed", percent: 60 });
      expect(log.mock.calls.at(-1)).toEqual(["atualização: download falhou: caiu"]);
      updates.install();
      expect(updater.downloads).toBe(2);
      expect(updates.status()).toEqual({ version: "0.7.0", step: "downloading", percent: 0 });
      updater.finish();
      await settle();
      expect(updates.status()).toMatchObject({ step: "ready" });
      expect(restart).not.toHaveBeenCalled();
    });

    it("o download falhou e ninguém clicou: a próxima verificação tenta de novo", async () => {
      const updates = start();
      found("0.7.0");
      updater.fail(new Error("caiu"));
      await settle();
      found("0.7.0");
      expect(updater.downloads).toBe(2);
      expect(updates.status()).toMatchObject({ step: "downloading" });
    });

    it("um download que sempre falha não se repete para sempre: depois de 3, só com o clique, ou com outra versão", async () => {
      expect(AUTO_DOWNLOADS).toBe(3);
      const updates = start();
      const failOnce = async () => {
        updater.fail(new Error("sha512 checksum mismatch"));
        await settle();
      };
      for (let i = 0; i < 5; i++) {
        found("0.7.0");
        await failOnce();
      }
      expect(updater.downloads).toBe(3);
      expect(updates.status()).toMatchObject({ step: "downloadFailed" });
      updates.install();
      expect(updater.downloads).toBe(4);
      await failOnce();
      found("0.7.0");
      expect(updater.downloads).toBe(4);
      found("0.7.1");
      expect(updater.downloads).toBe(5);
      await failOnce();
      found("0.7.1");
      expect(updater.downloads).toBe(6);
    });

    it("o reinício não saiu: a barra diz", async () => {
      const updates = start();
      await ready("0.7.0");
      updates.restartFailed();
      expect(updates.status()).toMatchObject({ step: "ready" });
      updates.install();
      updates.restartFailed();
      expect(notify).toHaveBeenLastCalledWith({ version: "0.7.0", step: "restartFailed", percent: 100 });
    });
  });
});

describe("updateFeed", () => {
  it("aceita só http em 127.0.0.1 ou localhost", () => {
    expect(updateFeed({ WF_UPDATE_URL: "http://127.0.0.1:8123/feed" })).toEqual({ provider: "generic", url: "http://127.0.0.1:8123/feed" });
    expect(updateFeed({ WF_UPDATE_URL: "http://localhost:8123/" })).toEqual({ provider: "generic", url: "http://localhost:8123/" });
  });

  it("recusa qualquer outro endereço, e sem a variável não troca nada", () => {
    for (const url of ["https://127.0.0.1:1/", "http://192.168.0.5:1/", "http://exemplo.com/", "file:///C:/x", "http://127.0.0.1.exemplo.com/", "nada"]) {
      expect(updateFeed({ WF_UPDATE_URL: url })).toBeNull();
    }
    expect(updateFeed({})).toBeNull();
  });
});

describe("restartToUpdate", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("se o app não sai no prazo, avisa; uma segunda chamada não reinstala de novo", async () => {
    const quitAndInstall = vi.fn();
    const onFailed = vi.fn();
    restartToUpdate({ quitAndInstall, onFailed, quitRequested: () => false, quit: vi.fn(), timeoutMs: 15_000 });
    restartToUpdate({ quitAndInstall, onFailed, quitRequested: () => false, quit: vi.fn(), timeoutMs: 15_000 });
    expect(quitAndInstall).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(onFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onFailed).toHaveBeenCalledTimes(1);
    // Depois da falha, a pessoa pode tentar de novo.
    restartToUpdate({ quitAndInstall, onFailed, quitRequested: () => false, quit: vi.fn(), timeoutMs: 15_000 });
    expect(quitAndInstall).toHaveBeenCalledTimes(2);
    // O reinício pendente é do módulo: termina aqui para não vazar para o próximo teste.
    await vi.advanceTimersByTimeAsync(15_000);
  });
});

describe("marca de religar o escritório", () => {
  it("vale uma vez só", () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-religar-"));
    try {
      writeResumeMark(dir, "0.1.0");
      expect(takeResumeMark(dir, "0.1.1")).toBe(true);
      expect(takeResumeMark(dir, "0.1.1")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("numa pasta que não existe, não há marca", () => {
    expect(takeResumeMark(join(tmpdir(), "wf-nao-existe-" + process.pid, "x"), "0.1.1")).toBe(false);
  });
});

describe("revisão final", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("um Sair pedido durante o reinício não é desfeito pela falha: o app sai em vez de voltar", async () => {
    const quitAndInstall = vi.fn();
    const onFailed = vi.fn();
    const quit = vi.fn();
    restartToUpdate({ quitAndInstall, onFailed, quitRequested: () => true, quit, timeoutMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onFailed).not.toHaveBeenCalled();
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it("a marca só religa se a versão mudou (instalador recusado não liga o escritório dias depois)", () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-religar-"));
    try {
      writeResumeMark(dir, "0.1.0");
      expect(takeResumeMark(dir, "0.1.0")).toBe(false);
      // A marca saiu mesmo assim: não fica para uma abertura futura.
      writeResumeMark(dir, "0.1.0");
      expect(takeResumeMark(dir, "0.1.1")).toBe(true);
      expect(takeResumeMark(dir, "0.1.1")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("updateFeed recusa usuário na URL, localhost com ponto e IPv6", () => {
    for (const url of ["http://x@127.0.0.1:1/", "http://localhost.:1/", "http://[::1]:1/"]) expect(updateFeed({ WF_UPDATE_URL: url })).toBeNull();
  });
});

import type { Me } from "@workforces/protocol";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/api";
import { SEND_APPEARANCE_TIMEOUT_MS } from "../src/office/send-appearance";
import { sendProfileName } from "../src/office/send-name";

const me = (name: string): Me => ({ id: 1, name, isAdmin: false, isOwner: false });

describe("sendProfileName", () => {
  it("perfil com outro nome: manda e devolve o nome novo", async () => {
    const put = vi.fn(async (name: string) => me(name));
    expect(await sendProfileName({ get: async () => "Chefe", current: "ana", put, log: vi.fn() })).toEqual({ result: "ok", name: "Chefe" });
    expect(put).toHaveBeenCalledWith("Chefe");
  });

  it("o mesmo nome, ou perfil sem nome: não manda nada", async () => {
    const put = vi.fn(async (name: string) => me(name));
    expect(await sendProfileName({ get: async () => "ana", current: "ana", put, log: vi.fn() })).toEqual({ result: "same", name: "ana" });
    expect(await sendProfileName({ get: async () => null, current: "ana", put, log: vi.fn() })).toEqual({ result: "same", name: "ana" });
    expect(put).not.toHaveBeenCalled();
  });

  it("o nome é de outra pessoa ali (409): continua com o de antes", async () => {
    const put = vi.fn(async () => {
      throw new ApiError(409, "Esse nome já está em uso.", "name-taken");
    });
    expect(await sendProfileName({ get: async () => "Bia", current: "ana", put, log: vi.fn() })).toEqual({ result: "taken", name: "ana" });
  });

  it("escritório que não responde: falha depois do prazo, sem lançar", async () => {
    vi.useFakeTimers();
    try {
      const log = vi.fn();
      const pending = sendProfileName({ get: async () => "Chefe", current: "ana", put: () => new Promise<Me>(() => {}), log });
      await vi.advanceTimersByTimeAsync(SEND_APPEARANCE_TIMEOUT_MS);
      expect(await pending).toEqual({ result: "failed", name: "ana" });
      expect(log).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

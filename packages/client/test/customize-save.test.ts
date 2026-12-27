import { describe, expect, it, vi } from "vitest";
import { LEGACY } from "@workforces/protocol";
import { ApiError } from "../src/api";
import { OFFICE_TIMEOUT_MS, saveProfile } from "../src/customize/save";
import { setLang } from "../src/i18n";

// Os textos esperados aqui estão em português.
setLang("pt-BR");

const appearance = LEGACY[3];
const input = { appearance, name: "ana" };
const okProfile = () => vi.fn(async () => ({ ok: true as const }));

describe("saveProfile", () => {
  it("o escritório que responde a tempo não deixa o prazo de 10 s armado (#22)", async () => {
    vi.useFakeTimers();
    try {
      expect(await saveProfile(input, { setName: okProfile(), setProfile: okProfile(), putOffice: vi.fn(async () => {}) })).toBe("saved");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("grava no perfil e manda ao escritório", async () => {
    const setProfile = okProfile();
    const putOffice = vi.fn(async () => {});
    expect(await saveProfile(input, { setName: okProfile(), setProfile, putOffice })).toBe("saved");
    expect(setProfile).toHaveBeenCalledWith(appearance);
    expect(putOffice).toHaveBeenCalledWith(input);
  });

  it("o escritório de versão antiga recusa (400): fica salvo no perfil", async () => {
    const setProfile = okProfile();
    const putOffice = vi.fn(async () => {
      throw new ApiError(400, "Aparência inválida.");
    });
    expect(await saveProfile(input, { setName: okProfile(), setProfile, putOffice })).toBe("office-refused");
    expect(setProfile).toHaveBeenCalledOnce();
  });

  it("um escritório de antes da aparência no servidor (404) também conta como recusa", async () => {
    const putOffice = vi.fn(async () => {
      throw new ApiError(404, "Caminho não encontrado.");
    });
    expect(await saveProfile(input, { setName: okProfile(), setProfile: okProfile(), putOffice })).toBe("office-refused");
  });

  it("outro erro do escritório (ou a rede) também deixa salvo no perfil", async () => {
    for (const error of [new ApiError(500, "erro"), new TypeError("rede")]) {
      const setProfile = okProfile();
      const putOffice = vi.fn(async () => {
        throw error;
      });
      expect(await saveProfile(input, { setName: okProfile(), setProfile, putOffice })).toBe("office-unreachable");
      expect(setProfile).toHaveBeenCalledOnce();
    }
  });

  it("fora de um escritório só grava o perfil", async () => {
    expect(await saveProfile(input, { setName: okProfile(), setProfile: okProfile(), putOffice: null })).toBe("saved");
  });

  it("o perfil recusa: não manda ao escritório", async () => {
    const putOffice = vi.fn(async () => {});
    const setProfile = vi.fn(async () => ({ ok: false as const, error: "Aparência inválida." }));
    expect(await saveProfile(input, { setName: okProfile(), setProfile, putOffice })).toBe("invalid");
    expect(putOffice).not.toHaveBeenCalled();
  });

  it("um escritório que não responde em 10 s conta como não avisado, com o perfil gravado", async () => {
    vi.useFakeTimers();
    try {
      const setProfile = okProfile();
      const putOffice = vi.fn(() => new Promise<void>(() => {}));
      const result = saveProfile(input, { setName: okProfile(), setProfile, putOffice });
      await vi.advanceTimersByTimeAsync(OFFICE_TIMEOUT_MS);
      expect(await result).toBe("office-unreachable");
      expect(setProfile).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("saveProfile — nome", () => {
  it("grava o nome no perfil e, fora do escritório, termina salvo", async () => {
    const setName = okProfile();
    expect(await saveProfile({ appearance, name: "Chefe" }, { setProfile: okProfile(), setName, putOffice: null })).toBe("saved");
    expect(setName).toHaveBeenCalledWith("Chefe");
  });

  it("o perfil recusa o nome: inválido, sem mandar ao escritório", async () => {
    const putOffice = vi.fn(async () => {});
    const setName = vi.fn(async () => ({ ok: false as const, error: "nome inválido" }));
    expect(await saveProfile({ appearance, name: "a b" }, { setProfile: okProfile(), setName, putOffice })).toBe("invalid");
    expect(putOffice).not.toHaveBeenCalled();
  });

  it("no escritório, o nome de outra pessoa (409) dá name-taken, com o perfil já com o nome novo", async () => {
    const setName = okProfile();
    const putOffice = vi.fn(async () => {
      throw new ApiError(409, "Esse nome já está em uso.", "name-taken");
    });
    expect(await saveProfile({ appearance, name: "Bia" }, { setProfile: okProfile(), setName, putOffice })).toBe("name-taken");
    expect(setName).toHaveBeenCalledWith("Bia");
  });
});

describe("saveProfile: estilo da mesa (#63)", () => {
  const style = { v: 1, desk: "white", laptop: "dark", plant: "flowers", toy: "duck" } as const;

  it("com estilo, grava no perfil e manda ao escritório junto", async () => {
    const setDeskStyle = okProfile();
    const putOffice = vi.fn(async () => {});
    const withStyle = { ...input, deskStyle: style };
    expect(await saveProfile(withStyle, { setName: okProfile(), setProfile: okProfile(), setDeskStyle, putOffice })).toBe("saved");
    expect(setDeskStyle).toHaveBeenCalledWith(style);
    expect(putOffice).toHaveBeenCalledWith(withStyle);
  });

  it("sem estilo (a pessoa não mexeu na aba Mesa), não grava estilo", async () => {
    const setDeskStyle = okProfile();
    expect(await saveProfile(input, { setName: okProfile(), setProfile: okProfile(), setDeskStyle, putOffice: null })).toBe("saved");
    expect(setDeskStyle).not.toHaveBeenCalled();
  });

  it("estilo recusado pelo perfil dá invalid", async () => {
    const setDeskStyle = vi.fn(async () => ({ ok: false as const, error: "x" }));
    expect(await saveProfile({ ...input, deskStyle: style }, { setName: okProfile(), setProfile: okProfile(), setDeskStyle, putOffice: null })).toBe("invalid");
  });
});

describe("saveProfile: estilo do robô (#75)", () => {
  const style = { v: 1, color: "red", accessory: "hat" } as const;

  it("com estilo, grava no perfil e manda ao escritório junto", async () => {
    const setRobotStyle = okProfile();
    const putOffice = vi.fn(async () => {});
    const withStyle = { ...input, robotStyle: style };
    expect(await saveProfile(withStyle, { setName: okProfile(), setProfile: okProfile(), setRobotStyle, putOffice })).toBe("saved");
    expect(setRobotStyle).toHaveBeenCalledWith(style);
    expect(putOffice).toHaveBeenCalledWith(withStyle);
  });

  it("sem estilo (a pessoa não mexeu na aba Robô), não grava estilo", async () => {
    const setRobotStyle = okProfile();
    expect(await saveProfile(input, { setName: okProfile(), setProfile: okProfile(), setRobotStyle, putOffice: null })).toBe("saved");
    expect(setRobotStyle).not.toHaveBeenCalled();
  });

  it("estilo recusado pelo perfil dá invalid", async () => {
    const setRobotStyle = vi.fn(async () => ({ ok: false as const, error: "x" }));
    expect(await saveProfile({ ...input, robotStyle: style }, { setName: okProfile(), setProfile: okProfile(), setRobotStyle, putOffice: null })).toBe("invalid");
  });
});

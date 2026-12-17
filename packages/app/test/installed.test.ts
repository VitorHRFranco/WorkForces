import { describe, expect, it } from "vitest";
import { installedAis } from "../src/agents/has-program.js";
import { mergePath } from "../src/win/system-path.js";

describe("quais IAs estão instaladas (#9)", () => {
  it("pergunta por cada uma; sem Node não dá para saber, e nenhuma fica como ausente", async () => {
    expect(await installedAis(async () => "node", async (ai) => ai !== "codex")).toEqual({ claude: true, codex: false, gemini: true });
    expect(await installedAis(async () => null, async () => false)).toEqual({ claude: true, codex: true, gemini: true });
  });
});

describe("mergePath: o PATH que mudou no sistema com o app aberto (#9)", () => {
  it("acrescenta no fim só as pastas novas, sem diferenciar maiúsculas nem a barra do fim", () => {
    expect(mergePath("C:\\a;C:\\B\\", ["c:\\A\\;C:\\b;C:\\nova", null, "C:\\nova;;C:\\outra"])).toBe("C:\\a;C:\\B\\;C:\\nova;C:\\outra");
  });

  it("sem nada novo, ou sem conseguir ler, fica igual", () => {
    expect(mergePath("C:\\a", [null, "C:\\A"])).toBe("C:\\a");
    expect(mergePath("", ["C:\\a"])).toBe("C:\\a");
  });
});

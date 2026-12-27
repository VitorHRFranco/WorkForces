import type { NewsRelease } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { pendingNews } from "../src/news.js";

const LIST: NewsRelease[] = ["0.6.0", "0.5.0", "0.4.1", "0.4.0"].map((version) => ({ version, items: [], fixes: [] }));
const pending = (newsSeen: string | null, current: string, firstTime = false) => pendingNews({ newsSeen, firstTime }, current, LIST);

describe("pendingNews (#137)", () => {
  it("quem acabou de instalar não vê novidades", () => {
    expect(pending(null, "0.5.0", true)).toBeNull();
    expect(pending("0.4.0", "0.5.0", true)).toBeNull();
  });

  it("um perfil de antes, sem a versão vista, conta como vindo da 0.4.1", () => {
    expect(pending(null, "0.4.1")).toBeNull();
    expect(pending(null, "0.5.0")).toEqual({ since: "0.4.1", current: "0.5.0" });
  });

  it("quem viu uma versão menor vê o que veio depois dela", () => {
    expect(pending("0.5.0", "0.6.0")).toEqual({ since: "0.5.0", current: "0.6.0" });
    expect(pending("0.4.0", "0.6.0")).toEqual({ since: "0.4.0", current: "0.6.0" });
  });

  it("a mesma versão, ou voltar para uma antiga, não mostra nada", () => {
    expect(pending("0.6.0", "0.6.0")).toBeNull();
    expect(pending("0.6.0", "0.5.0")).toBeNull();
  });

  it("uma versão sem texto (a inventada pelo CI) não abre o popup, nem com outras por ver", () => {
    expect(pending("0.6.0", "0.6.1-ci")).toBeNull();
    expect(pending("0.4.0", "0.6.1-ci")).toBeNull();
  });
});

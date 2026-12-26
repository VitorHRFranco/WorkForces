import { describe, expect, it } from "vitest";
import { MapWatch } from "../src/office/map-watch";

/** Uma página do app; `memory` é o que sobrevive a uma recarga (o sessionStorage). */
function page(memory: { mark: string | null }) {
  const seen = { reloads: 0 };
  const watch = new MapWatch({ reload: () => seen.reloads++, tried: () => memory.mark, setTried: (mark) => (memory.mark = mark) });
  return { watch, seen };
}

describe("o mapa do servidor mudou com a página aberta (#126)", () => {
  it("com o mesmo mapa, ou num servidor que não diz qual é o dele, nada acontece", () => {
    const { watch, seen } = page({ mark: null });
    watch.loaded("aaaa");
    expect([watch.announced("aaaa"), watch.announced(undefined)]).toEqual([false, false]);
    expect(seen.reloads).toBe(0);
  });

  it("com outro mapa, recarrega uma vez só, e o que chega depois já não vale para esta página", () => {
    const { watch, seen } = page({ mark: null });
    watch.loaded("aaaa");
    expect([watch.announced("bbbb"), watch.announced("bbbb"), watch.announced("aaaa")]).toEqual([true, true, true]);
    expect(seen.reloads).toBe(1);
  });

  it("o servidor respondeu antes de o mapa chegar: a conferência espera o mapa", () => {
    const memory = { mark: null };
    const { watch, seen } = page(memory);
    expect(watch.announced("bbbb")).toBe(false);
    watch.loaded("aaaa");
    expect(seen.reloads).toBe(1);
    const same = page({ mark: null });
    same.watch.announced("aaaa");
    same.watch.loaded("aaaa");
    expect(same.seen.reloads).toBe(0);
  });

  it("se a marca continua diferente depois de recarregar, não recarrega de novo; outra planta recarrega", () => {
    const memory = { mark: null };
    const first = page(memory);
    first.watch.loaded("aaaa");
    first.watch.announced("bbbb");
    const second = page(memory);
    second.watch.loaded("aaaa");
    expect(second.watch.announced("bbbb")).toBe(false);
    expect(second.seen.reloads).toBe(0);
    expect(second.watch.announced("cccc")).toBe(true);
    // E voltar à planta de antes recarrega: a marca guardada é só a última.
    const third = page(memory);
    third.watch.loaded("cccc");
    expect(third.watch.announced("bbbb")).toBe(true);
  });

  it("depois de a página e o servidor baterem, a mesma planta volta a fazer recarregar", () => {
    const memory = { mark: null };
    const first = page(memory);
    first.watch.loaded("aaaa");
    first.watch.announced("bbbb");
    page(memory).watch.loaded("bbbb");
    // Saiu do escritório, ele voltou à planta de antes, a pessoa entrou de novo e a planta mudou outra vez.
    const later = page(memory);
    later.watch.loaded("aaaa");
    expect(later.watch.announced("aaaa")).toBe(false);
    expect(later.watch.announced("bbbb")).toBe(true);
  });
});

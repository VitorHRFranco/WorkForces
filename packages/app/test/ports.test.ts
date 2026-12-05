import { describe, expect, it } from "vitest";
import { pickFreePort } from "../src/host/ports.js";

describe("pickFreePort", () => {
  it("devolve a primeira porta livre a partir da pedida", async () => {
    expect(await pickFreePort(4600, async (port) => port === 4602)).toBe(4602);
    expect(await pickFreePort(4600, async () => true)).toBe(4600);
  });

  it("desiste depois de 100 tentativas", async () => {
    const tried: number[] = [];
    expect(
      await pickFreePort(4600, async (port) => {
        tried.push(port);
        return false;
      }),
    ).toBeNull();
    expect(tried).toHaveLength(100);
    expect(tried.at(-1)).toBe(4699);
  });

  it("não passa de 65535", async () => {
    const tried: number[] = [];
    expect(
      await pickFreePort(65535, async (port) => {
        tried.push(port);
        return false;
      }),
    ).toBeNull();
    expect(tried).toEqual([65535]);
  });
});

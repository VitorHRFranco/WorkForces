import { describe, expect, it } from "vitest";
import { AGENT_PROTOCOL_VERSION, CLOSE_CODES, LIMITS, PICK_DESK_PARAM, PROTOCOL_VERSION } from "../src/index.js";

describe("constantes do protocolo", () => {
  it("seguem a spec", () => {
    expect(PROTOCOL_VERSION).toBe(3);
    expect(AGENT_PROTOCOL_VERSION).toBe(2);
    expect(LIMITS).toEqual({ maxCols: 500, maxRows: 200, maxFrameBytes: 262144, maxLabelLength: 64, maxChatLength: 1000, chatHistory: 200 });
    expect(CLOSE_CODES).toEqual({
      invalidMessage: 4000,
      unauthorized: 4001,
      protocolMismatch: 4002,
      originNotAllowed: 4003,
      rateLimited: 4008,
      replacedByNewTab: 4009,
      officeFull: 4010,
      kicked: 4011,
      banned: 4012,
    });
    expect(PICK_DESK_PARAM).toBe("pickDesk");
  });
});

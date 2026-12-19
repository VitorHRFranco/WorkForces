import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_VOICE_PREFS } from "@workforces/protocol";
import { expect, it } from "vitest";
import { ProfileStore } from "../src/profile.js";

it("as preferências de voz (#89) voltam num store novo, sem apagar o resto do perfil", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-profile-voice-"));
  try {
    const file = join(dir, "profile.json");
    writeFileSync(file, JSON.stringify({ name: "ana" }));
    expect(new ProfileStore(file).voice()).toEqual(DEFAULT_VOICE_PREFS);
    const chosen = { ...DEFAULT_VOICE_PREFS, mode: "open" as const, pttKey: "KeyT", volume: 0.4, hearing: false };
    new ProfileStore(file).setVoice(chosen);
    expect(new ProfileStore(file).voice()).toEqual(chosen);
    expect(JSON.parse(readFileSync(file, "utf8")).name).toBe("ana");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

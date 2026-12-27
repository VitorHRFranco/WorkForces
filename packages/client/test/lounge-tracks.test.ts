import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOUNGE_TRACKS } from "@workforces/protocol";
import { expect, it } from "vitest";

const folder = fileURLToPath(new URL("../public/music/", import.meta.url));

/** A duração de um Ogg Opus: a posição da última página, em amostras de 48 kHz, menos as que o decodificador joga fora no começo. */
function opusSeconds(file: Buffer): number {
  const head = file.indexOf("OpusHead");
  const last = file.lastIndexOf("OggS");
  return (Number(file.readBigInt64LE(last + 6)) - file.readUInt16LE(head + 10)) / 48_000;
}

it("as músicas do lounge (#125): a ordem, um arquivo por faixa e a duração de cada um", () => {
  expect(LOUNGE_TRACKS.map(({ title }) => title)).toEqual(["Windows Down", "2 Hour Delay", "Morning Coffee", "Creature Comforts", "Something In the Air", "Glad To Be Stuck Inside"]);
  expect(readdirSync(folder).sort()).toEqual(LOUNGE_TRACKS.map(({ id }) => `${id}.ogg`).sort());
  // O servidor vira a faixa pelo relógio: a duração na lista tem de ser a do arquivo.
  for (const { id, seconds } of LOUNGE_TRACKS) expect(Math.abs(opusSeconds(readFileSync(`${folder}${id}.ogg`)) - seconds), id).toBeLessThan(0.05);
});

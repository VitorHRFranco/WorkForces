import { describe, expect, it } from "vitest";
import { BOARD_IMAGE_MAX_BYTES, boardImageFilename, validateBoardPng } from "../src/board-save.js";

const VALID_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

describe("board-save (#119)", () => {
  it("aceita PNG válido até 10 MB e recusa tipo errado, assinatura falsa ou excesso de tamanho", () => {
    expect(validateBoardPng(VALID_PNG)).toBe(VALID_PNG);
    expect(validateBoardPng(Buffer.from(VALID_PNG))).toBeInstanceOf(Uint8Array);

    expect(validateBoardPng(null)).toBeNull();
    expect(validateBoardPng("png")).toBeNull();
    expect(validateBoardPng([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).toBeNull();
    expect(validateBoardPng(new Uint8Array(4))).toBeNull();
    expect(validateBoardPng(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))).toBeNull();

    const tooBig = new Uint8Array(BOARD_IMAGE_MAX_BYTES + 1);
    tooBig.set(VALID_PNG.slice(0, 8));
    expect(validateBoardPng(tooBig)).toBeNull();
  });

  it("gera nome sugerido com data e extensão .png", () => {
    const date = new Date(2026, 11, 24, 9, 5);
    expect(boardImageFilename("quadro", date)).toBe("quadro-2026-12-24-0905.png");
    expect(boardImageFilename("whiteboard", date)).toBe("whiteboard-2026-12-24-0905.png");
  });
});

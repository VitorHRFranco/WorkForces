import { describe, expect, it } from "vitest";
import {
  API_ERROR_CODES,
  DEFAULT_ROBOT_STYLE,
  ROBOT_ACCESSORIES,
  ROBOT_COLORS,
  RobotStyle,
  ServerToClient,
  parseRobotStyle,
  robotStyleKey,
} from "../src/index.js";

describe("estilo do robô (#75)", () => {
  it("o esquema aceita o padrão e combinações válidas, e recusa cor e acessório desconhecidos", () => {
    expect(DEFAULT_ROBOT_STYLE).toEqual({ v: 1, color: "classic", accessory: "none" });
    expect(RobotStyle.safeParse(DEFAULT_ROBOT_STYLE).success).toBe(true);
    expect(RobotStyle.safeParse({ v: 1, color: "red", accessory: "hat" }).success).toBe(true);
    expect(RobotStyle.safeParse({ v: 1, color: "gold", accessory: "none" }).success).toBe(false);
    expect(RobotStyle.safeParse({ v: 1, color: "classic", accessory: "cape" }).success).toBe(false);
    expect(RobotStyle.safeParse({ v: 2, color: "classic", accessory: "none" }).success).toBe(false);
  });

  it("parseRobotStyle devolve o estilo válido e null para lixo sem lançar", () => {
    const style = { v: 1, color: "purple", accessory: "crown" };
    expect(parseRobotStyle(style)).toEqual(style);
    expect(parseRobotStyle({ v: 1, color: "gold", accessory: "none" })).toBeNull();
    expect(parseRobotStyle({ v: 1, color: "red", accessory: "cape" })).toBeNull();
    expect(parseRobotStyle({ v: 2, color: "red", accessory: "hat" })).toBeNull();
    expect(parseRobotStyle("lixo")).toBeNull();
    expect(parseRobotStyle(123)).toBeNull();
    expect(parseRobotStyle(null)).toBeNull();
    expect(parseRobotStyle(undefined)).toBeNull();
    expect(parseRobotStyle({})).toBeNull();
  });

  it("robotStyleKey dá o mesmo texto qualquer que seja a ordem das chaves", () => {
    const a = parseRobotStyle({ v: 1, color: "teal", accessory: "headset" });
    const b = parseRobotStyle({ accessory: "headset", color: "teal", v: 1 });
    expect(a && b && robotStyleKey(a)).toBe(b && robotStyleKey(b));
    expect(a && robotStyleKey(a)).not.toBe(robotStyleKey({ v: 1, color: "teal", accessory: "none" }));
  });

  it("cores e acessórios na ordem da aba, e os códigos de erro existem", () => {
    expect(ROBOT_COLORS).toEqual(["classic", "red", "orange", "yellow", "green", "teal", "purple", "pink"]);
    expect(ROBOT_ACCESSORIES).toEqual(["none", "hat", "antenna", "glasses", "bow", "headset", "crown", "beanie"]);
    expect(API_ERROR_CODES).toContain("bad-robot-style");
    expect(API_ERROR_CODES).toContain("robot-style-rate");
  });

  it("DeskInfo aceita robotStyle qualquer (servidor mais novo) e sem robotStyle (servidor antigo)", () => {
    const desk = { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false };
    const updated = ServerToClient.safeParse({ type: "deskUpdated", desk: { ...desk, robotStyle: { v: 9, color: "gold" } } });
    expect(updated.success).toBe(true);
    if (updated.success && updated.data.type === "deskUpdated") expect(updated.data.desk.robotStyle).toEqual({ v: 9, color: "gold" });
    expect(ServerToClient.safeParse({ type: "deskUpdated", desk }).success).toBe(true);
  });
});

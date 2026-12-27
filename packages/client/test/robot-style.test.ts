import { DEFAULT_ROBOT_STYLE, ROBOT_ACCESSORIES, ROBOT_COLORS, parseRobotStyle, type AgentInfo, type DeskInfo, type OfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { ROBOT_COLOR_SWATCHES, randomRobotStyle, robotAccessoryLabel, robotColorLabel } from "../src/customize/robot-options";
import { layoutDesks, robotAccessoryKey, robotLook, robotTextureKey } from "../src/game/desk-layout";
import { setLang, t } from "../src/i18n";

setLang("pt-BR");

const agent = (extra: Partial<AgentInfo> = {}): AgentInfo => ({
  id: "00000000-0000-4000-8000-000000000001",
  ownerId: 1,
  ownerName: "ana",
  label: "loja",
  status: "idle",
  connected: true,
  ownerAway: false,
  ...extra,
});

describe("chaves e visual do robô na cena (#75)", () => {
  it("robotTextureKey devolve robot-classic para undefined ou cor desconhecida, e robot-<cor> para cores válidas", () => {
    expect(robotTextureKey(undefined)).toBe("robot-classic");
    expect(robotTextureKey(null)).toBe("robot-classic");
    expect(robotTextureKey("gold")).toBe("robot-classic");
    for (const color of ROBOT_COLORS) expect(robotTextureKey(color)).toBe(`robot-${color}`);
  });

  it("robotAccessoryKey devolve null para none ou desconhecido, e robot-acc-<acessório> para os demais", () => {
    expect(robotAccessoryKey(undefined)).toBeNull();
    expect(robotAccessoryKey(null)).toBeNull();
    expect(robotAccessoryKey("none")).toBeNull();
    expect(robotAccessoryKey("cape")).toBeNull();
    expect(robotAccessoryKey("hat")).toBe("robot-acc-hat");
    for (const accessory of ROBOT_ACCESSORIES) {
      expect(robotAccessoryKey(accessory)).toBe(accessory === "none" ? null : `robot-acc-${accessory}`);
    }
  });

  it("com o dono fora, robô e acessório recebem alpha 0.5; valor desconhecido cai em classic/none", () => {
    const away = robotLook(agent({ ownerAway: true }), null, { v: 1, color: "red", accessory: "hat" });
    expect(away).toMatchObject({ alpha: 0.5, accessoryAlpha: 0.5, texture: "robot-red", accessory: "robot-acc-hat" });

    const present = robotLook(agent(), null, { v: 1, color: "teal", accessory: "crown" });
    expect(present).toMatchObject({ alpha: 1, accessoryAlpha: 1, texture: "robot-teal", accessory: "robot-acc-crown" });

    const unknown = robotLook(agent(), null, { v: 9, color: "gold", accessory: "cape" });
    expect(unknown).toMatchObject({ alpha: 1, accessoryAlpha: 1, texture: "robot-classic", accessory: null });
  });

  it("layoutDesks leva o robotStyle válido da mesa e descarta lixo de servidor mais novo", () => {
    const map: OfficeMap = {
      tileSize: 16,
      cols: 10,
      rows: 10,
      widthPx: 160,
      heightPx: 160,
      backgroundColor: null,
      walls: [],
      spawn: { x: 8, y: 8 },
      tilesetImage: "tiles.png",
      seats: [],
      props: [],
      rooms: [], doors: [], doorStyle: "wood", boards: [],
      music: [],
      desks: [
        { id: "mesa-1", zone: { x: 0, y: 0, width: 64, height: 64 }, slots: [{ x: 32, y: 32 }] },
        { id: "mesa-2", zone: { x: 80, y: 0, width: 64, height: 64 }, slots: [{ x: 112, y: 32 }] },
      ],
    };
    const desks = new Map<string, DeskInfo>([
      ["mesa-1", { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false, robotStyle: { v: 1, color: "red", accessory: "hat" } }],
      ["mesa-2", { id: "mesa-2", ownerId: 2, ownerName: "bia", closed: false, robotStyle: { v: 1, color: "gold", accessory: "cape" } }],
    ]);
    const [one, two] = layoutDesks(map, desks, [agent()]);
    expect(one!.robotStyle).toEqual({ v: 1, color: "red", accessory: "hat" });
    expect(two!.robotStyle).toBeNull();
  });
});

describe("opções da aba Robô (#75)", () => {
  it("toda cor e todo acessório têm rótulo em pt-BR e en, e toda cor tem amostra", () => {
    for (const lang of ["pt-BR", "en"] as const) {
      setLang(lang);
      expect(t("customize.robot")).toBe(lang === "pt-BR" ? "Robô" : "Robot");
      for (const color of ROBOT_COLORS) {
        expect(robotColorLabel(color)).toBe(`robot.color.${color}`);
        expect(t(robotColorLabel(color))).not.toMatch(/^robot\./);
        expect(ROBOT_COLOR_SWATCHES[color]).toMatch(/^#[0-9a-f]{6}$/i);
      }
      for (const accessory of ROBOT_ACCESSORIES) {
        expect(robotAccessoryLabel(accessory)).toBe(`robot.acc.${accessory}`);
        expect(t(robotAccessoryLabel(accessory))).not.toMatch(/^robot\./);
      }
    }
    setLang("pt-BR");
    expect(DEFAULT_ROBOT_STYLE).toEqual({ v: 1, color: "classic", accessory: "none" });
  });

  it("Aleatório na aba Robô sorteia um estilo válido", () => {
    expect(randomRobotStyle(() => 0)).toEqual({ v: 1, color: ROBOT_COLORS[0], accessory: ROBOT_ACCESSORIES[0] });
    expect(randomRobotStyle(() => 0.999)).toEqual({ v: 1, color: ROBOT_COLORS.at(-1), accessory: ROBOT_ACCESSORIES.at(-1) });
    for (let i = 0; i < 20; i++) expect(parseRobotStyle(randomRobotStyle())).not.toBeNull();
  });
});

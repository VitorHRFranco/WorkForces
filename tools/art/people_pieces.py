"""As peças do personagem que não vêm prontas do LPC Revised (#128 e #129): as da coleção LPC Universal, encaixadas na faixa de
768x256 do app, e as de desenho próprio (roupas pintadas por cima de uma peça do LPC, chapéus, tiaras e a cor dos olhos).

Como toda peça, saem na cor de referência da família, e o app troca só os tons dessa rampa. O que tem cor fixa (o pelo branco, os
ossos, a palha) nunca pode usar um tom dela: `fixed` confere.
"""
import json
import math
import os

from PIL import Image

import catalog
from source import LPC_DIR, REPO

ULPC_DIR = os.path.join(REPO, "assets", "ulpc")
CELL = 64
COLUMNS, ROWS = 12, 4
IDLE, SITTING = 8, 11  # colunas da faixa: a primeira parada e a sentada
BACK, LEFT, FRONT, RIGHT = range(4)  # linhas da faixa

with open(os.path.join(LPC_DIR, "ramps.json"), encoding="utf-8") as _source:
    RAMPS = json.load(_source)

# Os tons em que a coleção LPC Universal desenha cabelo e roupa, do escuro para o claro, como as rampas do LPC Revised.
ULPC_TONES = {
    "hair": ["#260d14", "#6a1108", "#a42600", "#bf4000", "#e55600", "#ff8a00"],
    "clothing": ["#281820", "#4d4a5d", "#958080", "#c4b59f", "#e5e6c7", "#ffffff"],
}
# O gorro vermelho tem 5 tons próprios.
ULPC_CAP_TONES = ["#400b1f", "#651117", "#82171c", "#ab1e1e", "#cd2429"]


def rgb(tone):
    return tuple(int(tone[i:i + 2], 16) for i in (1, 3, 5))


def new_cell():
    return Image.new("RGBA", (CELL, CELL))


def cell(sheet, column, row):
    return sheet.crop((column * CELL, row * CELL, (column + 1) * CELL, (row + 1) * CELL))


def mirrored(image):
    return image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def swap(image, tones):
    """Troca cada tom por outro ({de: para}, em #rrggbb); o resto fica."""
    table = {rgb(source): rgb(target) for source, target in tones.items()}
    data = bytearray(image.tobytes())
    for at in range(0, len(data), 4):
        target = data[at + 3] and table.get((data[at], data[at + 1], data[at + 2]))
        if target:
            data[at:at + 3] = bytes(target)
    return Image.frombytes("RGBA", image.size, bytes(data))


def stacked(*layers):
    sheet = Image.new("RGBA", layers[0].size)
    for layer in layers:
        sheet.alpha_composite(layer)
    return sheet


def fixed(color, tone, family="clothing"):
    """O tom (0 a 5) de uma cor fixa: o app não o troca, então ele não pode ser um dos tons de referência da família."""
    chosen = RAMPS[family]["named"][color][max(0, min(5, tone))]
    if chosen in RAMPS[family]["reference"]:
        raise ValueError(f"{color} {tone} ({chosen}) é um tom de referência de {family}: mudaria com a cor da peça")
    return chosen


# ---------------------------------------------------------------- da coleção LPC Universal

def ulpc_band(files, dy=0):
    """As poses de uma peça do LPC Universal na faixa do app: os 8 passos (a coluna 0 de lá é a pessoa parada), os 3 quadros parados
    e a pose sentada numa cadeira. `dy` desce a peça dentro de cada quadro."""
    walk, idle, sitting = (Image.open(os.path.join(ULPC_DIR, *path.split("/"))).convert("RGBA") for path in files)
    frames = [(walk, step) for step in range(1, 9)] + [(idle, 0), (idle, 0), (idle, 1), (sitting, 2)]
    sheet = Image.new("RGBA", (COLUMNS * CELL, ROWS * CELL))
    for column, (source, at) in enumerate(frames):
        for row in range(ROWS):
            frame = cell(source, at, row).crop((0, 0, CELL, CELL - dy))
            sheet.paste(frame, (column * CELL, row * CELL + dy))
    return sheet


def to_reference(image, family):
    tones = dict(zip(ULPC_TONES[family], RAMPS[family]["reference"]))
    if family == "hair":
        tones["#a22600"] = tones["#a42600"]  # um tom quase igual ao terceiro, em alguns cabelos
    return swap(image, tones)


def ulpc_piece(piece):
    """As faixas de uma peça do LPC Universal: {(corpo, camada): imagem}, como as do LPC Revised."""
    files = catalog.ulpc_files(piece)
    # Cabelos, barba e gorros descem 1 px: as cabeças de lá ficam um pixel mais altas.
    dy = 1 if piece["slot"] in ("HAIR_STYLES", "HATS") else 0
    if "trim" in piece:
        reference = RAMPS["clothing"]["reference"]
        cap = swap(ulpc_band(files[(None, "")], dy), {tone: reference[round(i * 5 / 4)] for i, tone in enumerate(ULPC_CAP_TONES)})
        trim = swap(ulpc_band(files[(None, "trim")], dy), {tone: fixed("White", i) for i, tone in enumerate(ULPC_TONES["clothing"])})
        return {(None, ""): stacked(cap, trim)}
    if piece.get("fixed"):  # a barba do Papai Noel é sempre branca
        white = {tone: fixed("White", i, "hair") for i, tone in enumerate(ULPC_TONES["hair"])}
        return {key: swap(ulpc_band(paths, dy), white) for key, paths in files.items()}
    return {key: to_reference(ulpc_band(paths, dy), piece["family"]) for key, paths in files.items()}


# ---------------------------------------------------------------- roupas pintadas por cima de uma peça

class Pixel:
    """Um pixel da roupa. `x` e `y` são os do quadro parado da mesma direção (de lado, sempre virado para a direita), para a estampa
    andar junto com o corpo; o resto diz em que parte da roupa ele está."""

    __slots__ = ("x", "y", "tone", "view", "sitting", "hem", "cuff", "front", "bone")

    @property
    def torso(self):
        return 25 <= self.x <= 38

    def middle(self):
        """A distância até o meio do corpo, de frente e de costas."""
        return abs(self.x - 31.5)

    def lighter(self, by):
        return min(5, self.tone + by)

    def darker(self, by):
        return max(1, self.tone - by)


def first_row(alpha):
    """A linha mais alta com desenho no meio do quadro."""
    return next((y for y in range(CELL) if any(alpha[y * CELL + x] for x in range(24, 40))), 0)


def painted(base, body, painter):
    """Pinta uma peça na cor de referência, em todas as poses. `painter(pixel)` devolve None (fica como está), um número (outro tom
    da cor da peça) ou um tom fixo (#rrggbb). O contorno (tom 0) nunca muda."""
    reference = RAMPS["clothing"]["reference"]
    tones = {rgb(tone): i for i, tone in enumerate(reference)}
    sheet = Image.new("RGBA", base.size)
    for row in range(ROWS):
        side = row in (LEFT, RIGHT)
        still = first_row(cell(base, IDLE, row).getchannel("A").tobytes())
        for column in range(COLUMNS):
            image, skin = cell(base, column, row), cell(body, column, row)
            if row == LEFT:
                image, skin = mirrored(image), mirrored(skin)
            alpha, under = image.getchannel("A").tobytes(), skin.getchannel("A").tobytes()
            dx = 3 if column == SITTING and side else 0  # de lado, o corpo senta 3 px à frente
            dy = first_row(alpha) - still
            pixels = image.load()

            def cloth(x, y):
                return 0 <= x < CELL and 0 <= y < CELL and alpha[y * CELL + x]

            def bare(x, y):
                return 0 <= x < CELL and 0 <= y < CELL and under[y * CELL + x] and not alpha[y * CELL + x]

            painting = {}
            for y in range(CELL):
                xs = [x for x in range(CELL) if cloth(x, y)]
                for x in xs:
                    pixel = Pixel()
                    pixel.x, pixel.y = x - dx, y - dy
                    pixel.tone = tones.get(pixels[x, y][:3], 0)
                    pixel.view = "side" if side else "back" if row == BACK else "front"
                    pixel.sitting = column == SITTING
                    if pixel.tone == 0:
                        continue
                    # Quantos pixels faltam até a barra e até a pele da mão, e a distância da frente do corpo (de lado).
                    pixel.hem = next((n for n in range(1, 5) if not cloth(x, y + n)), 9)
                    near = [abs(i) + j for i in range(-3, 4) for j in range(4) if bare(x + i, y + j)] if pixel.y > 38 else []
                    pixel.cuff = min(near, default=9)
                    pixel.front = xs[-1] - x
                    start, end = x, x
                    while cloth(start - 1, y):
                        start -= 1
                    while cloth(end + 1, y):
                        end += 1
                    pixel.bone = x == (start + end) // 2  # o meio de cada perna
                    painting[x, y] = painter(pixel)
            for at, choice in painting.items():
                if choice is not None:
                    pixels[at] = (*rgb(reference[choice] if isinstance(choice, int) else choice), 255)
            sheet.paste(mirrored(image) if row == LEFT else image, (column * CELL, row * CELL))
    return sheet


def white(pixel, by=2):
    return fixed("White", pixel.lighter(by))


def striped(p):
    return white(p) if p.y % 4 in (0, 1) else None


def plaid(p):
    across, down = (p.x + (p.view == "side")) % 4 in (0, 1), p.y % 4 in (0, 1)
    if p.view == "front" and p.x in (31, 32) and p.y > 35:  # a abertura, com os botões
        return fixed("White", 5) if p.x == 32 and p.y % 3 == 0 else None
    if across and down:
        return p.darker(2)
    return p.darker(1) if across or down else white(p, 1)


def hoodie(p):
    if p.view == "front":
        if p.middle() == 1.5 and 35 <= p.y <= 38:  # os cordões
            return fixed("White", 5 if p.y < 37 else 4)
        if p.y == 41 and p.middle() <= 4.5 or p.y in (42, 43) and p.middle() in (4.5, 5.5):  # o bolso
            return p.darker(2)
    if p.view == "back" and p.y <= 38 and p.middle() <= 5.5:  # o capuz
        return p.darker(1) if p.y < 38 else 1
    return p.darker(1) if p.cuff <= 1 or p.hem <= 1 and p.y >= 44 else None


def blazer(p):
    if p.view == "front":
        opening = max(0.0, (43 - p.y) * 0.55)
        if p.middle() < opening and p.y >= 34:
            tie = p.middle() <= 0.5 and p.y >= 36
            return fixed("Red", p.lighter(1) if p.y > 36 else 3) if tie else white(p)
        if p.middle() < opening + 1.1 and p.y <= 43:  # a lapela
            return p.darker(2)
        if p.y == 44 and p.x == 32:
            return fixed("Yellow", 4)
        if p.middle() == 0.5 and p.y >= 44:
            return 1
    if p.view == "side" and p.front in (1, 2) and p.y <= 40:
        return white(p) if p.front == 1 else p.darker(2)
    return white(p, 1) if p.cuff <= 1 and not (p.torso and p.hem <= 2) else None


def santa_coat(p):
    if p.cuff <= 3 and not (p.torso and p.y < 44 and not p.sitting):
        return white(p)
    if not p.torso:
        return None
    if p.y in (42, 43):  # o cinto
        buckle = p.view == "front" and 30 <= p.x <= 33 and not (p.x in (31, 32) and p.y == 43)
        return fixed("Yellow", 3) if buckle else fixed("Black", min(2, p.tone))
    opening = p.view == "front" and p.x in (31, 32) or p.view == "side" and p.front in (1, 2) and p.y <= 42
    return white(p) if p.y <= 35 or p.hem <= 2 and p.y >= 44 or opening else None


def christmas_sweater(p):
    x = p.x + (p.view == "side")
    if p.cuff <= 2:
        return white(p, 1)
    if p.y == 36 and x % 2 == 0:
        return white(p)
    if not 24 <= x <= 39:
        return None
    if p.hem <= 1 and p.y >= 44:
        return white(p, 1)
    if 38 <= p.y <= 42:  # os pinheiros: um grande na frente, pequenos dos lados e atrás
        half = {38: 0.6, 39: 1.6, 40: 1.6, 41: 2.6, 42: 0.6}[p.y]
        front = p.view == "front"
        away = abs(x - 31.5) if front else abs((x - 24) % 8 - 4)
        if away <= (half if front else half - 0.6):
            return fixed("Bronze", 3) if p.y == 42 else fixed("Green", p.lighter(1))
        if front and p.y in (39, 41) and away in (4.5, 6.5):
            return fixed("White", 5)
    return white(p) if p.y == 44 and x % 2 else None


def skeleton_top(p):
    bone = fixed("White", 5 if p.tone >= 2 else 4)
    if p.view == "side":
        rib = p.y in (37, 39, 41) and 29 <= p.x < 37 - (p.y - 37) // 2
        arm = 37 <= p.y <= 42 and p.x == 25 - (p.y > 39)
        return bone if rib or arm else None
    spine = p.x in (31, 32) and 36 <= p.y <= 45
    rib = p.y in (37, 39, 41) and 27 <= p.x <= 36 or p.y == 44 and 28 <= p.x <= 35
    lean = (p.y > 38) + (p.y > 41)
    arm = not p.sitting and 37 <= p.y <= 43 and p.x in (23 - lean, 40 + lean)
    return bone if spine or rib or arm else None


def pumpkin_sweater(p):
    if p.y <= 35 and p.torso or p.cuff <= 2 or p.hem <= 1 and p.y >= 44 and p.torso:
        return fixed("Green", p.lighter(1))
    if p.view != "front":
        return None
    face = {37: (2.5,), 38: (1.5, 2.5, 3.5), 40: (3.5, 4.5), 41: (0.5, 2.5, 3.5, 4.5), 42: (0.5, 1.5, 3.5)}
    return fixed("Black", 1) if p.middle() in face.get(p.y, ()) else None


def skeleton_pants(p):
    if p.y == 47 and p.view != "side" and 28 <= p.x <= 35:  # a bacia
        return fixed("White", 5)
    if not 49 <= p.y <= 57 or p.y == 53:  # o joelho separa os dois ossos
        return None
    leg = p.bone if p.view == "side" else p.x in (28, 35)
    return fixed("White", 5) if leg else None


def patched_pants(p):
    patches = {
        "front": ((26, 52, "Red"), (35, 49, "Yellow")),
        "back": ((35, 48, "Red"),),
        "side": ((30, 50, "Yellow"),),
    }
    for x, y, color in patches[p.view]:
        if x <= p.x <= x + 2 and y <= p.y <= y + 2:
            return fixed(color, 3 + (p.x + p.y) % 2)
    return None


def sneakers(p):
    if p.hem == 2:  # a sola
        return fixed("White", 5)
    return fixed("White", 4) if p.view == "front" and p.y == 57 else None


PAINTERS = {
    "shirt-14": striped,
    "shirt-15": plaid,
    "shirt-16": hoodie,
    "shirt-17": blazer,
    "santa-coat": santa_coat,
    "christmas-sweater": christmas_sweater,
    "skeleton-top": skeleton_top,
    "pumpkin-sweater": pumpkin_sweater,
    "skeleton-pants": skeleton_pants,
    "patched-pants": patched_pants,
    "sneakers": sneakers,
}


# ---------------------------------------------------------------- saias

def short_skirt(sheet):
    """A saia rodada cortada acima do joelho, com a barra no contorno."""
    outline = (*rgb(RAMPS["clothing"]["reference"][0]), 255)
    pixels = sheet.load()
    for row in range(ROWS):
        for column in range(COLUMNS):
            end = row * CELL + (55 if column == SITTING else 54)
            for x in range(column * CELL, (column + 1) * CELL):
                if pixels[x, end][3]:
                    pixels[x, end] = outline
                for y in range(end + 1, (row + 1) * CELL):
                    pixels[x, y] = (0, 0, 0, 0)
    return sheet


def junina_skirt(sheet):
    """A saia rodada com bolinhas, duas fitas e o babado branco."""
    tones = {rgb(tone): i for i, tone in enumerate(RAMPS["clothing"]["reference"])}
    pixels = sheet.load()
    for top in range(sheet.height):
        y = top % CELL
        for x in range(sheet.width):
            tone = tones.get(pixels[x, top][:3], 0) if pixels[x, top][3] else 0
            if tone == 0:
                continue
            if y in (52, 55):
                color = fixed("Yellow" if y == 52 else "Spring", tone + 1)
            elif y >= 58:
                color = fixed("White", tone + 2)
            elif y in (48, 50) and (x % CELL + y // 2 * 2) % 5 == 0:
                color = fixed("White", 5)
            else:
                continue
            pixels[x, top] = (*rgb(color), 255)
    return sheet


SKIRTS = {"skirt-01": short_skirt, "junina-skirt": junina_skirt}


# ---------------------------------------------------------------- chapéus e tiaras

STRAW = ["#4a2f16", "#8a5a22", "#b98232", "#d9a748", "#f0c96e", "#fbe6a4"]
HORN = ["#4a2f16", "#7f4c31", "#ae6b3f"]


class Canvas:
    """Um quadro em que o chapéu é desenhado, por cima da cabeça parada. `m` são os tons da cor da peça."""

    def __init__(self):
        self.image = new_cell()
        self.pixels = self.image.load()
        self.m = RAMPS["clothing"]["reference"]

    def dot(self, x, y, tone):
        self.pixels[x, y] = (*rgb(tone), 255)

    def ellipse(self, cx, cy, rx, ry, tone_of):
        for y in range(CELL):
            for x in range(CELL):
                inside = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2
                if inside <= 1:
                    self.dot(x, y, tone_of(x, y, inside))

    def outline(self, tone):
        alpha = self.image.getchannel("A").tobytes()
        around = [
            (x, y)
            for y in range(CELL)
            for x in range(CELL)
            if not alpha[y * CELL + x]
            and any(0 <= x + i < CELL and 0 <= y + j < CELL and alpha[(y + j) * CELL + x + i] for i, j in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        ]
        for x, y in around:
            self.dot(x, y, tone)
        return self


def shade(offset, light, middle, dark, left=-0.6, right=0.5):
    """O tom de uma forma redonda com a luz vindo da esquerda; `offset` vai de -1 (borda esquerda) a 1 (direita)."""
    return light if left < offset < 0 else middle if offset < right else dark


def straw_hat(view):
    c = Canvas()
    c.ellipse(32, 24.6, 13.5, 3.6, lambda x, y, inside: STRAW[2] if inside > 0.8 or y > 26 else STRAW[3] if (x + y) % 3 else STRAW[4])
    for y in range(12, 25):
        half = 7.6 - (0.9 if y < 13 else 0)
        for x in range(CELL):
            offset = (x + 0.5 - 32) / half
            if abs(offset) <= 1:
                tone = shade(offset, 4, 3, 2, -0.55, 0.55) - ((x * 2 + y) % 5 == 0)
                c.dot(x, y, STRAW[tone])
            if y in (21, 22, 23) and abs(x + 0.5 - 32) <= 7.6:  # a fita é da cor escolhida
                c.dot(x, y, c.m[4 if abs(x - 29) < 3 and y == 21 else 3 if y < 23 else 2])
    c.outline(STRAW[0])
    if view != "back":
        for x, y in ((19, 26), (23, 28), (41, 28), (45, 26), (28, 29), (36, 29)):  # os fiapos da aba
            c.dot(x, y, STRAW[4])
    return c.image


def witch_hat(view):
    c = Canvas()
    c.ellipse(32, 24.8, 15, 3.8, lambda x, y, inside: c.m[3] if inside <= 0.75 and x < 34 else c.m[2])
    bend = -5.5 if view == "back" else 5.5
    for y in range(6, 25):
        down = (y - 6) / 18
        half, middle = 0.8 + 7.4 * down ** 0.9, 32 + bend * (1 - down) ** 1.8
        for x in range(CELL):
            offset = (x + 0.5 - middle) / half
            if abs(offset) > 1:
                continue
            tone = 4 if -0.6 < offset < -0.1 else 3 if offset < 0.4 else 2
            c.dot(x, y, fixed("Orange", 3 if y < 23 else 2) if 21 <= y <= 23 else c.m[tone - (y in (12, 17))])
    if view == "front":  # a fivela
        for x in range(30, 35):
            for y in range(20, 24):
                c.dot(x, y, fixed("Yellow", 3) if x in (30, 34) or y in (20, 23) else c.m[1])
    return c.outline(c.m[0]).image


def cap(view):
    c = Canvas()
    for y in range(15, 27):
        half = 9.6 * math.sqrt(max(0, 1 - ((25 - y) / 10.5) ** 2)) if y < 25 else 9.6
        for x in range(CELL):
            if abs(x + 0.5 - 32) <= half:
                offset = (x + 0.5 - 32) / 9.6
                c.dot(x, y, c.m[4 if -0.6 < offset < 0 and y < 21 else 3 if offset < 0.5 else 2])
    if view == "front":
        c.ellipse(32, 26.4, 9.6, 2.6, lambda x, y, _: c.m[3] if y < 27 else c.m[2])
        for x in range(23, 42):
            c.dot(x, 24, c.m[1])
        for x in range(26, 34):
            c.dot(x, 25, c.m[4])
    elif view == "side":
        c.ellipse(41, 26, 6.5, 1.7, lambda x, y, _: c.m[2] if y >= 26 else c.m[3])
        for x in range(23, 42):
            c.dot(x, 24, c.m[2])
    else:
        for x in range(28, 36):  # o fecho
            c.dot(x, 24, c.m[1])
            c.dot(x, 25, c.m[1])
    c.dot(31, 14, c.m[2])
    c.dot(32, 14, c.m[2])
    return c.outline(c.m[0]).image


def beanie(_view):
    c = Canvas()
    for y in range(13, 27):
        half = 9.9 * math.sqrt(max(0, 1 - ((25 - y) / 12.5) ** 2)) if y < 23 else 10.2
        for x in range(CELL):
            if abs(x + 0.5 - 32) <= half:
                tone = shade((x + 0.5 - 32) / 10, 4, 3, 2)
                ridge = x % 2 if y >= 23 else x % 3 == 0  # a barra dobrada e os pontos do tricô
                c.dot(x, y, c.m[max(1, tone - ridge)])
    c.ellipse(32, 11.5, 3.2, 2.8, lambda x, y, inside: fixed("White", 5 if x < 32 and y < 12 else 4 if inside < 0.6 else 3))
    return c.outline(c.m[0]).image


def headband(c, view):
    """A tiara: de frente e de costas, um arco por cima da cabeça; de lado, uma faixa que desce."""
    if view == "side":
        for y in range(17, 26):
            for x in (31, 32):
                c.dot(x, y, c.m[3 if y < 21 else 2])
        return
    top = 18 if view == "front" else 19
    for x in range(23, 42):
        y = top + round(((x - 32) / 9.5) ** 2 * 5)
        for at in (y, y + 1):
            if y <= 25:
                c.dot(x, at, c.m[3 if y == top else 2])


def reindeer(view):
    c = Canvas()
    horn = [(0, 0), (0, -1), (0, -2), (-1, -3), (-1, -4), (-2, -5), (-2, -6), (-3, -4), (-4, -5), (1, -4), (1, -5), (2, -6)]
    for base, top, turn in ((31, 16, 1), (35, 17, -1)) if view == "side" else ((26, 17, 1), (37, 17, -1)):
        for x, y in horn:
            c.dot(base + turn * x, top + y, HORN[2])
        for x, y in horn[:3]:
            c.dot(base + turn * x + (turn < 0), top + y, HORN[1])
    c.outline(HORN[0])
    headband(c, view)
    return c.image


def cat_ears(view):
    c = Canvas()
    for base, turn in ((29, 1),) if view == "side" else ((24, 1), (39, -1)):
        for up, (start, end) in enumerate(((0, 6), (0, 5), (0, 4), (1, 3), (1, 2))):  # um triângulo com a ponta para fora
            for x in range(start, end):
                c.dot(base + turn * x, 18 - up, c.m[3 if x < 3 else 2])
        if view == "front":
            for x, up in ((2, 0), (3, 0), (2, 1)):
                c.dot(base + turn * x, 18 - up, fixed("Cerise", 5))
    c.outline(c.m[0])
    headband(c, view)
    return c.image


HATS = {"cap": cap, "beanie": beanie, "reindeer": reindeer, "witch-hat": witch_hat, "cat-ears": cat_ears, "straw-hat": straw_hat}


def head_moves(head):
    """O quanto a cabeça anda em cada quadro, a partir do quadro parado da mesma direção: {(coluna, linha): (dx, dy)}."""
    moves = {}
    for row in range(ROWS):
        still = cell(head, IDLE, row).getbbox()
        for column in range(COLUMNS):
            box = cell(head, column, row).getbbox()
            moves[column, row] = (box[0] - still[0], box[1] - still[1])
    return moves


def hat_band(draw, moves):
    """O chapéu nas 4 direções, acompanhando a cabeça. De costas, ela fica 1 px mais baixa."""
    views = {BACK: draw("back"), FRONT: draw("front"), RIGHT: draw("side")}
    views[LEFT] = mirrored(views[RIGHT])
    sheet = Image.new("RGBA", (COLUMNS * CELL, ROWS * CELL))
    for (column, row), (dx, dy) in moves.items():
        frame = new_cell()
        frame.paste(views[row], (dx, dy + (row == BACK)))
        sheet.paste(frame, (column * CELL, row * CELL))
    return sheet


# ---------------------------------------------------------------- olhos

# Os três tons da íris, do escuro para o claro. A cabeça masculina usa tons um pouco diferentes ao andar.
IRIS = [("#18506f", "#2a3c49"), ("#4f8fba", "#5686ae"), ("#6cdce7", "#57cee4")]


def eyes_of(head):
    """Só as íris da cabeça, nos tons de referência dos olhos: a camada que o app recolore."""
    tones = {rgb(tone): rgb(target) for group, target in zip(IRIS, catalog.EYES["Blue"]) for tone in group}
    data = bytearray(head.tobytes())
    for at in range(0, len(data), 4):
        target = data[at + 3] and tones.get((data[at], data[at + 1], data[at + 2]))
        data[at:at + 4] = bytes((*target, 255)) if target else b"\0\0\0\0"
    return Image.frombytes("RGBA", head.size, bytes(data))


# ---------------------------------------------------------------- todas

def build(parts, part_name):
    """As faixas de todas as peças novas: {arquivo: imagem}. `parts` são as do LPC Revised, já montadas."""
    images = {}
    for body in catalog.BODIES:
        images[part_name("eyes", body, "")] = eyes_of(parts[part_name("head", body, "")])
    moves = head_moves(parts[part_name("head", "feminine", "")])
    for piece in catalog.EXTRA_PIECES:
        name = piece["id"]
        if "ulpc" in piece:
            for (body, layer), image in ulpc_piece(piece).items():
                images[part_name(name, body, layer)] = SKIRTS.get(name, lambda sheet: sheet)(image)
        elif "over" in piece:
            for body in catalog.BODIES:
                images[part_name(name, body, "")] = painted(parts[part_name(piece["over"], body, "")], parts[part_name("body", body, "")], PAINTERS[name])
        else:
            images[part_name(name, None, "")] = hat_band(HATS[name], moves)
    return images


def hair_lift(parts, part_name, hair):
    """Quantos pixels uma tiara sobe com este cabelo: o quanto ele passa do alto de um cabelo rente, no quadro parado de frente."""
    head = cell(parts[part_name("head", "feminine", "")], IDLE, FRONT)
    head.alpha_composite(cell(parts[part_name(hair, None, "")], IDLE, FRONT))
    alpha = head.getchannel("A").tobytes()
    top = next(y for y in range(CELL) if any(alpha[y * CELL + x] for x in range(28, 36)))
    return max(0, 16 - top)

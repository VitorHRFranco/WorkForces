"""As peças de decorar (#127): recortes do LPC e desenho próprio, no estilo dos móveis que vêm com as plantas (looks.py).

O nome de uma peça fica gravado nos bancos dos escritórios: um nome já lançado nunca muda nem sai. O catálogo que a tela mostra é
packages/protocol/src/decor-catalog.ts."""
import random

from PIL import Image, ImageDraw

from looks import FURNITURE, clock, rgb, shade
from source import lpc, trim

SHADOW = (24, 22, 34, 70)
SEATING = FURNITURE + "Seating/"
RUGS = FURNITURE + "Rugs/"
WALL_ITEMS = "Objects/Wall Items/"


def canvas(w, h):
    im = Image.new("RGBA", (w, h))
    return im, ImageDraw.Draw(im)


def cut(sheet, x, y, w, h):
    return trim(sheet.crop((x, y, x + w, y + h)))


# ---------------------------------------------------------------- desenho próprio


def server_rack():
    im, d = canvas(38, 66)
    d.rectangle((1, 60, 37, 65), fill=SHADOW)
    d.rectangle((0, 0, 35, 63), fill=rgb("#15171f"))
    d.rectangle((1, 1, 34, 7), fill=rgb("#4a505c"))
    d.line((1, 1, 34, 1), fill=rgb("#7c858f"))
    d.rectangle((1, 9, 34, 61), fill=rgb("#23273a"))
    d.rectangle((3, 11, 32, 59), fill=rgb("#1a1c27"))
    for i in range(8):
        y = 12 + i * 6
        d.rectangle((4, y, 31, y + 4), fill=rgb("#343a4a"))
        d.line((4, y, 31, y), fill=rgb("#4d5568"))
        for k in range(4):
            d.line((6 + k * 3, y + 2, 7 + k * 3, y + 2), fill=rgb("#1a1c27"))
        for k, c in enumerate(("#7ddc91", "#7ddc91", "#5aa9e6") if i % 3 else ("#7ddc91", "#fada54", "#5aa9e6")):
            d.point((23 + k * 3, y + 2), fill=rgb(c))
    d.line((33, 11, 33, 59), fill=(180, 210, 230, 60))
    return im


def locker(colors):
    n = len(colors)
    w = 18 * n + 2
    im, d = canvas(w + 1, 62)
    d.rectangle((1, 57, w, 61), fill=SHADOW)
    d.rectangle((0, 0, w - 1, 59), fill=rgb("#3c4250"))
    d.rectangle((1, 1, w - 2, 6), fill=rgb("#d5dadb"))
    d.line((1, 6, w - 2, 6), fill=rgb("#a3abb2"))
    for i, color in enumerate(colors):
        x = 1 + i * 18
        for y, c in ((8, color), (33, colors[(i + 1) % n])):
            c = rgb(c)
            d.rectangle((x, y, x + 17, y + 23), fill=c, outline=shade(c, -34))
            d.line((x + 1, y + 1, x + 16, y + 1), fill=shade(c, 24))
            for k in (4, 6, 8):
                d.line((x + 5, y + k, x + 12, y + k), fill=shade(c, -26))
            d.rectangle((x + 13, y + 12, x + 14, y + 15), fill=rgb("#3c4250"))
    return im


def round_table(top):
    im, d = canvas(58, 38)
    c = rgb(top)
    d.ellipse((6, 26, 52, 37), fill=SHADOW)
    d.rectangle((26, 20, 31, 33), fill=rgb("#4a505c"))
    d.ellipse((17, 30, 40, 36), fill=rgb("#3c4250"))
    d.ellipse((0, 0, 57, 27), fill=shade(c, -60))
    d.ellipse((1, 0, 56, 24), fill=shade(c, -14))
    d.ellipse((2, 1, 55, 22), fill=c)
    d.arc((4, 2, 53, 21), 190, 300, fill=shade(c, 14))
    d.rectangle((14, 8, 22, 13), fill=rgb("#f4f4ee"))
    d.line((16, 10, 20, 10), fill=rgb("#8b949c"))
    d.rectangle((36, 9, 39, 12), fill=rgb("#3f7fe0"))
    return im


def high_table(top):
    im, d = canvas(34, 46)
    c = rgb(top)
    d.ellipse((6, 37, 27, 45), fill=SHADOW)
    d.rectangle((15, 12, 18, 40), fill=rgb("#4a505c"))
    d.line((15, 12, 15, 40), fill=rgb("#7c858f"))
    d.ellipse((8, 37, 25, 43), fill=rgb("#3c4250"))
    d.ellipse((0, 0, 33, 17), fill=shade(c, -60))
    d.ellipse((1, 0, 32, 15), fill=c)
    d.arc((3, 1, 30, 13), 190, 300, fill=shade(c, 16))
    d.rectangle((10, 4, 13, 8), fill=rgb("#c84a44"))
    d.rectangle((19, 6, 22, 10), fill=rgb("#f4f4ee"))
    return im


def pingpong():
    im, d = canvas(108, 58)
    c = rgb("#2f6fa8")
    d.rectangle((4, 44, 104, 56), fill=SHADOW)
    for x in (8, 94):
        d.rectangle((x, 38, x + 4, 54), fill=rgb("#3c4250"))
    d.rectangle((0, 0, 107, 43), fill=rgb("#1d2a3c"))
    d.rectangle((1, 1, 106, 38), fill=c)
    d.rectangle((1, 39, 106, 42), fill=shade(c, -44))
    d.rectangle((1, 1, 106, 38), outline=rgb("#eef0ee"))
    d.line((1, 20, 106, 20), fill=shade(c, 60))
    d.rectangle((52, -2, 55, 46), fill=rgb("#3c4250"))
    d.line((53, 0, 53, 44), fill=rgb("#f4f4ee"))
    for y in range(1, 44, 3):
        d.point((54, y), fill=rgb("#f4f4ee"))
    for x, y, k in ((18, 10, "#c84a44"), (84, 27, "#23273a")):
        d.ellipse((x, y, x + 8, y + 8), fill=rgb(k))
        d.rectangle((x + 7, y + 7, x + 10, y + 9), fill=rgb("#c89a68"))
    d.rectangle((39, 15, 40, 16), fill=rgb("#ffffff"))
    return im


def foosball():
    im, d = canvas(78, 54)
    d.rectangle((8, 42, 74, 52), fill=SHADOW)
    for x in (11, 62):
        d.rectangle((x, 34, x + 5, 50), fill=rgb("#3b2b26"))
    d.rectangle((5, 4, 72, 41), fill=rgb("#3b2b26"))
    d.rectangle((6, 5, 71, 33), fill=rgb("#7a4a30"))
    d.rectangle((6, 34, 71, 40), fill=rgb("#5d3726"))
    d.rectangle((10, 8, 67, 30), fill=rgb("#3f9a5a"))
    d.rectangle((10, 8, 67, 30), outline=rgb("#2c6e41"))
    d.line((38, 9, 38, 29), fill=rgb("#dff0e2"))
    d.ellipse((33, 14, 43, 24), outline=rgb("#dff0e2"))
    for i, x in enumerate((17, 27, 49, 59)):
        d.line((x, 0, x, 37), fill=rgb("#cfd6da"))
        d.rectangle((x - 1, 35 if i % 2 else 0, x + 1, 39 if i % 2 else 3), fill=rgb("#23273a"))
        for y in ((12, 19, 26) if i in (1, 2) else (15, 23)):
            d.rectangle((x - 2, y - 2, x + 1, y + 2), fill=rgb("#c84a44" if i % 2 else "#3f7fe0"))
    d.point((40, 19), fill=rgb("#ffffff"))
    return im


def flipchart():
    im, d = canvas(38, 58)
    d.ellipse((4, 51, 34, 57), fill=SHADOW)
    for a, b in (((9, 36), (3, 55)), ((28, 36), (34, 55)), ((18, 36), (18, 51))):
        d.line((*a, *b), fill=rgb("#4a505c"), width=2)
    d.rectangle((3, 0, 34, 41), fill=rgb("#4a505c"))
    d.rectangle((4, 4, 33, 39), fill=rgb("#f7f7f2"))
    d.rectangle((4, 1, 33, 3), fill=rgb("#8b949c"))
    d.line([(8, 32), (14, 24), (20, 27), (29, 13)], fill=rgb("#3f7fe0"), width=2)
    d.polygon([(29, 10), (31, 16), (25, 14)], fill=rgb("#3f7fe0"))
    d.line((8, 8, 19, 8), fill=rgb("#c84a44"))
    d.line((8, 12, 16, 12), fill=rgb("#8b949c"))
    d.line((8, 36, 29, 36), fill=rgb("#4a505c"))
    return im


def glass_divider(frame):
    w = 64
    im, d = canvas(w, 48)
    f = rgb(frame)
    d.rectangle((0, 0, w - 1, 46), fill=shade(f, -40))
    d.rectangle((1, 1, w - 2, 3), fill=shade(f, 50))
    for y in range(5, 42):
        for x in range(2, w - 2):
            im.putpixel((x, y), (190, 222, 232, 120 if (x + y) % 26 not in (0, 1, 2, 6) else 175))
    for y in (18, 19, 20, 21, 22):
        for x in range(2, w - 2):
            im.putpixel((x, y), (244, 248, 249, 150))
    d.rectangle((w // 2 - 1, 4, w // 2, 43), fill=f)
    d.rectangle((1, 42, w - 2, 45), fill=f)
    d.line((1, 42, w - 2, 42), fill=shade(f, 40))
    return im


def glass_side(frame, depth=64):
    im, d = canvas(6, depth + 26)
    f = rgb(frame)
    d.rectangle((0, 0, 5, depth + 25), fill=shade(f, -40))
    d.rectangle((1, 1, 4, depth), fill=shade(f, 50))
    d.line((2, 2, 2, depth - 1), fill=(190, 222, 232, 255))
    d.rectangle((1, depth + 2, 4, depth + 22), fill=(150, 190, 204, 255))
    d.line((1, depth + 23, 4, depth + 23), fill=f)
    return im


def beanbag(color):
    im, d = canvas(36, 30)
    c = rgb(color)
    d.ellipse((2, 20, 34, 29), fill=SHADOW)
    d.ellipse((1, 6, 33, 28), fill=shade(c, -60))
    d.ellipse((2, 6, 32, 26), fill=c)
    d.ellipse((8, 0, 27, 15), fill=shade(c, -60))
    d.ellipse((9, 1, 26, 14), fill=shade(c, -14))
    d.ellipse((7, 11, 27, 22), fill=shade(c, 18))
    d.arc((4, 9, 30, 25), 20, 80, fill=shade(c, -30))
    d.line((17, 1, 18, 4), fill=shade(c, -60))
    return im


def kanban():
    im, d = canvas(86, 42)
    d.rectangle((0, 0, 85, 41), fill=rgb("#4a505c"))
    d.rectangle((2, 2, 83, 38), fill=rgb("#f7f7f2"))
    d.rectangle((1, 39, 84, 40), fill=rgb("#a3abb2"))
    for i, (head, cards) in enumerate((("#c84a44", ("#fada54", "#f492be", "#fada54", "#7cc6f0")), ("#d9b24a", ("#7cc6f0", "#fada54")), ("#3f9a5a", ("#a5e08c", "#a5e08c", "#f492be")))):
        x = 4 + i * 27
        d.rectangle((x, 4, x + 23, 7), fill=rgb(head))
        d.line((x + 25, 4, x + 25, 36), fill=rgb("#cfd6da"))
        for k, c in enumerate(cards):
            cx, cy = x + (k % 2) * 12, 10 + (k // 2) * 13
            d.rectangle((cx, cy, cx + 9, cy + 9), fill=rgb(c))
            d.line((cx + 2, cy + 3, cx + 7, cy + 3), fill=shade(rgb(c), -60))
            d.line((cx + 2, cy + 6, cx + 5, cy + 6), fill=shade(rgb(c), -60))
    return im


def cork_board():
    rng = random.Random(3)
    im, d = canvas(58, 40)
    d.rectangle((0, 0, 57, 39), fill=rgb("#5d3726"))
    d.rectangle((1, 1, 56, 38), fill=rgb("#8a5a3a"))
    d.rectangle((3, 3, 54, 36), fill=rgb("#c99a63"))
    for _ in range(120):
        d.point((rng.randrange(3, 55), rng.randrange(3, 37)), fill=shade(rgb("#c99a63"), rng.choice((-18, 14))))
    for x, y, w, h, c in ((6, 6, 12, 15, "#f7f7f2"), (22, 5, 11, 9, "#fada54"), (37, 7, 14, 11, "#7cc6f0"), (8, 25, 15, 9, "#f492be"), (27, 18, 10, 14, "#f7f7f2"), (41, 22, 11, 11, "#a5e08c")):
        d.rectangle((x + 1, y + 1, x + w, y + h), fill=rgb("#94683f"))
        d.rectangle((x, y, x + w - 1, y + h - 1), fill=rgb(c))
        for k in range(3, h - 2, 3):
            d.line((x + 2, y + k, x + w - 4, y + k), fill=shade(rgb(c), -60))
        d.point((x + w // 2, y + 1), fill=rgb("#c84a44"))
    return im


def brazil_flag():
    """A bandeira do Brasil nas proporções oficiais (20 x 14 módulos, aqui de 2,5 px), com a borda escura das peças de parede."""
    w, h, m = 50, 35, 2.5
    im, d = canvas(w, h)
    green, yellow, blue, white = (rgb(c) for c in ("#1f8a43", "#f2c51d", "#24408e", "#eef0ea"))
    cx, cy = w / 2, h / 2
    for y in range(h):
        for x in range(w):
            px, py = x + 0.5 - cx, y + 0.5 - cy
            c = green
            if abs(px) / (8.3 * m) + abs(py) / (5.3 * m) <= 1:
                c = yellow
            if px * px + py * py <= (3.5 * m) ** 2:
                # A faixa: um arco com o centro embaixo e à esquerda do círculo.
                arc = ((px + 2 * m) ** 2 + (py - 7 * m) ** 2) ** 0.5
                c = white if 7.75 * m <= arc <= 8.55 * m else blue
            if x in (0, w - 1) or y in (0, h - 1):
                c = shade(c, -26)
            d.point((x, y), fill=c)
    for x, y in ((20, 20), (24, 19), (28, 20), (22, 22), (26, 22), (24, 24), (29, 23), (28, 13)):
        d.point((x, y), fill=white)
    return im


def exit_sign():
    im, d = canvas(34, 15)
    g = rgb("#1f9a57")
    d.rectangle((0, 0, 33, 14), fill=shade(g, -60))
    d.rectangle((1, 1, 32, 13), fill=g)
    w = rgb("#f4f8f2")
    d.rectangle((6, 3, 7, 4), fill=w)
    d.line((6, 5, 8, 8), fill=w)
    d.line((5, 7, 9, 6), fill=w)
    d.line((7, 8, 5, 11), fill=w)
    d.line((8, 8, 10, 11), fill=w)
    d.line((14, 7, 21, 7), fill=w)
    d.line((19, 5, 21, 7), fill=w)
    d.line((19, 9, 21, 7), fill=w)
    d.rectangle((25, 3, 30, 11), outline=w)
    return im


def extinguisher():
    im, d = canvas(18, 34)
    d.rectangle((3, 0, 14, 8), fill=rgb("#c84a44"), outline=rgb("#8a2a2a"))
    d.rectangle((8, 2, 9, 6), fill=rgb("#f4f4ee"))
    d.rectangle((7, 11, 10, 13), fill=rgb("#23273a"))
    d.line((10, 12, 14, 16), fill=rgb("#23273a"))
    d.line((14, 16, 14, 24), fill=rgb("#23273a"))
    d.rounded_rectangle((4, 14, 12, 32), 3, fill=rgb("#8a2a2a"))
    d.rounded_rectangle((5, 14, 11, 31), 2, fill=rgb("#d5433d"))
    d.line((6, 16, 6, 29), fill=rgb("#f0847d"))
    d.rectangle((5, 21, 11, 25), fill=rgb("#f4f4ee"))
    return im


def world_clocks():
    im, d = canvas(70, 25)
    for i, (h, m, c) in enumerate((((3, -2), (0, -5), "#3f7fe0"), ((-3, 1), (4, 2), "#3f9a5a"), ((2, 3), (-4, -2), "#d9b24a"))):
        x = i * 26
        im.alpha_composite(clock(), (x, 0))
        d.ellipse((x + 3, 3, x + 13, 13), fill=rgb("#f4f4ee"))
        d.line((x + 8, 8, x + 8 + h[0], 8 + h[1]), fill=rgb("#23273a"))
        d.line((x + 8, 8, x + 8 + m[0], 8 + m[1]), fill=rgb("#6c757f"))
        d.rectangle((x, 19, x + 16, 23), fill=rgb(c))
        d.line((x + 3, 21, x + 13, 21), fill=rgb("#f4f4ee"))
    return im


def green_wall(w):
    rng = random.Random(9)
    im, d = canvas(w, 42)
    d.rectangle((0, 0, w - 1, 41), fill=rgb("#3b2b26"))
    d.rectangle((2, 2, w - 3, 39), fill=rgb("#1f3d2b"))
    tones = ("#2c6e41", "#3f9a5a", "#5cb85f", "#2f7f52", "#86cf6a")
    for _ in range(w * 5):
        x, y, r = rng.randrange(3, w - 5), rng.randrange(3, 37), rng.randrange(1, 4)
        c = rgb(rng.choice(tones))
        d.ellipse((x, y, x + r, y + r), fill=c)
        d.point((x, y), fill=shade(c, 26))
    for _ in range(w // 9):
        x, y = rng.randrange(5, w - 7), rng.randrange(5, 35)
        d.rectangle((x, y, x + 1, y + 1), fill=rgb(rng.choice(("#f492be", "#fada54", "#f4f4ee"))))
    d.rectangle((0, 0, w - 1, 41), outline=rgb("#3b2b26"))
    d.rectangle((1, 1, w - 2, 40), outline=rgb("#6b4a35"))
    return im


def plain_rug(base, line, w, h):
    im, d = canvas(w, h)
    c = rgb(base)
    d.rectangle((0, 0, w - 1, h - 1), fill=shade(c, -30))
    d.rectangle((1, 1, w - 2, h - 2), fill=c)
    d.rectangle((5, 5, w - 6, h - 6), outline=rgb(line))
    d.rectangle((6, 6, w - 7, h - 7), outline=rgb(line))
    for y in range(2, h - 2, 2):
        for x in range(2 + y % 4 // 2, w - 2, 4):
            p = im.getpixel((x, y))
            im.putpixel((x, y), shade(p, 8))
    return im


def threshold(h):
    """A soleira de metal num vão de parede, por cima da troca de piso."""
    im, d = canvas(6, h)
    d.rectangle((0, 0, 5, h - 1), fill=rgb("#3c4250"))
    d.line((1, 0, 1, h - 1), fill=rgb("#a3abb2"))
    d.line((4, 0, 4, h - 1), fill=rgb("#6c757f"))
    return im


# ---------------------------------------------------------------- as peças: {nome: (imagem, bloqueio)}, como build_art.build_props()

# As cores das folhas do LPC, na ordem delas.
SOFAS = {"white": (0, 0), "orange": (160, 0), "green": (320, 0), "blue": (0, 128), "navy": (160, 128), "leather": (320, 128)}
UPHOLSTERY = ("amber", "red", "blue", "green", "brown", "black", "gray", "white")
WOODS = ("light", "wood", "brown", "oak", "olive", "white", "black")
BEANBAGS = {"amber": "#e8a93c", "red": "#c84a44", "blue": "#4a90c4", "green": "#4f9a55", "brown": "#7a4e36", "black": "#3a3b4a", "gray": "#8b939e", "white": "#e6e6de"}
PLAIN_RUGS = {"navy": ("#3d4f73", "#8ea3bf"), "gray": ("#7c858f", "#cfd6da"), "rust": ("#a0583c", "#e0b08c"), "green": ("#4f7f62", "#a9cfae"), "graphite": ("#5d6472", "#cfd6da")}
BINS = {"black": (64, 0), "blue": (0, 0), "white": (128, 0), "green": (0, 64), "purple": (128, 64)}  # a cinza é a das plantas ("bin")

# Na ordem das colunas da folha. De lado, só o encosto barra: quem chega pela frente alcança o assento.
ARMCHAIR_SOLID = {"front": [-12, -8, 24, 8], "right": [-12, -8, 13, 8], "left": [-1, -8, 13, 8], "back": [-12, -8, 24, 8]}

# Os mesmos desenhos das plantas prontas, que já têm nome: não entram duas vezes.
ALREADY = {"sofa-green": "sofa", "sofa-navy": "sofa-navy", "sofa-leather": "sofa-leather", "armchair-green-back": "armchair-back", "armchair-black-back": "armchair-navy", "armchair-brown-back": "armchair-leather"}


def seating():
    pieces = {}
    sofa = lpc(SEATING + "Sofa, Casual A.png")
    for color, (x, y) in SOFAS.items():
        if f"sofa-{color}" not in ALREADY:
            pieces[f"sofa-{color}"] = (cut(sofa, x, y, 96, 64), [-46, -20, 92, 20])
        pieces[f"sofa-{color}-back"] = (cut(sofa, x, y + 64, 96, 32), [-46, -16, 92, 16])
        pieces[f"sofa-{color}-right"] = (cut(sofa, x + 96, y, 32, 84), [-14, -72, 15, 72])
        pieces[f"sofa-{color}-left"] = (cut(sofa, x + 128, y, 32, 84), [-1, -72, 15, 72])
    armchair, ottoman, stool = lpc(SEATING + "Chair, Sofa A.png"), lpc(SEATING + "Ottoman, Medium A.png"), lpc(SEATING + "Bar Stools.png")
    for i, color in enumerate(UPHOLSTERY):
        for column, (side, solid) in enumerate(ARMCHAIR_SOLID.items()):
            name = f"armchair-{color}-{side}"
            if name not in ALREADY:
                pieces[name] = (cut(armchair, column * 32, i * 32, 32, 32), solid)
        pieces[f"ottoman-{color}"] = (cut(ottoman, i % 4 * 32, i // 4 * 32, 32, 32), [-14, -8, 28, 8])
        pieces[f"stool-{color}"] = (cut(stool, i * 32, 0, 32, 32), None)
        pieces[f"beanbag-{color}"] = (beanbag(BEANBAGS[color]), None)
    chair = lpc(SEATING + "Chair, Office.png")
    for side, box in (("front", (0, 32, 32, 48)), ("right", (32, 0, 32, 32)), ("back", (0, 0, 32, 32)), ("left", (32, 32, 32, 32))):
        pieces[f"office-chair-{side}"] = (cut(chair, *box), None)
    return pieces


def tables():
    pieces = {"pingpong": (pingpong(), [-52, -34, 104, 34]), "foosball": (foosball(), [-32, -28, 64, 28])}
    for name, top in (("white", "#eef0ee"), ("wood", "#b98a5c")):
        pieces[f"round-table-{name}"] = (round_table(top), [-26, -20, 52, 20])
        pieces[f"high-table-{name}"] = (high_table(top), [-12, -12, 24, 12])
    end_table = lpc(FURNITURE + "End Table.png")
    for i, name in enumerate(WOODS):
        pieces[f"end-table-{name}"] = (cut(end_table, 0, i * 32, 32, 32), [-9, -10, 18, 10])
    return pieces


def office():
    lamp, bins, planter = lpc(FURNITURE + "Lighting, Floor.png"), lpc(FURNITURE + "Bin.png"), lpc(FURNITURE + "Planter.png")
    pieces = {
        "rack": (server_rack(), [-18, -16, 36, 16]),
        "locker-blue": (locker(("#6f86a8", "#8ea3bf", "#6f86a8")), [-28, -14, 56, 14]),
        "locker-color": (locker(("#d9824a", "#4a90c4", "#d9b24a")), [-28, -14, 56, 14]),
        "flipchart": (flipchart(), [-14, -8, 28, 8]),
        "lamp-arc": (cut(lamp, 0, 64, 32, 54), [-14, -6, 10, 6]),
        "lamp-wood": (cut(lamp, 64, 64, 32, 54), [-6, -6, 12, 6]),
        "lamp-blue": (cut(lamp, 128, 128, 32, 54), [-6, -6, 12, 6]),
        "lamp-paper": (cut(lamp, 64, 128, 32, 54), [-6, -6, 12, 6]),
        "planter-fern": (cut(planter, 0, 33, 32, 52), [-14, -14, 28, 14]),
        "planter-flowers": (cut(planter, 32, 48, 32, 36), [-14, -14, 28, 14]),
    }
    for name, frame in (("light", "#67717d"), ("dark", "#343541")):
        pieces[f"glass-divider-{name}"] = (glass_divider(frame), [-32, -6, 64, 6])
        pieces[f"glass-divider-{name}-side"] = (glass_side(frame), [-3, -84, 6, 84])
    for name, (x, y) in BINS.items():
        pieces[f"bin-{name}"] = (cut(bins, x, y, 32, 32), None)
    return pieces


def wall():
    landscape, still, mirrors = (lpc(f"{WALL_ITEMS}{name}.png") for name in ("Paintings, Landscape", "Paintings, Still Life", "Mirrors"))
    pieces = {
        "landscape-waterfall": cut(landscape, 12, 0, 40, 32),
        "landscape-wave": cut(landscape, 72, 0, 50, 32),
        "landscape-harbor": cut(landscape, 12, 32, 40, 32),
        "landscape-beach": cut(landscape, 96, 32, 32, 32),
        "landscape-desert": cut(landscape, 6, 66, 84, 30),
        "landscape-hills": cut(landscape, 6, 98, 84, 30),
        "landscape-night": cut(landscape, 96, 64, 32, 52),
        "still-almond": cut(still, 12, 0, 42, 32),
        "still-vase": cut(still, 64, 8, 32, 46),
        "still-roses": cut(still, 96, 0, 32, 32),
        "still-table": cut(still, 12, 34, 42, 30),
        "mirror-wide": cut(mirrors, 0, 4, 64, 26),
        "mirror-round": cut(mirrors, 0, 32, 32, 32),
        "green-wall": green_wall(94),
        "green-wall-small": green_wall(50),
        "kanban": kanban(),
        "cork-board": cork_board(),
        "world-clocks": world_clocks(),
        "exit-sign": exit_sign(),
        "extinguisher": extinguisher(),
        "flag-brazil": brazil_flag(),
    }
    return {name: (image, None) for name, image in pieces.items()}


def rugs():
    diamond, vine = lpc(RUGS + "Diamond Rug, tiling.png"), lpc(RUGS + "Swirling Vine Rug.png")
    pieces = {"rug-vine-blue": cut(vine, 0, 0, 160, 64), "rug-vine-rose": cut(vine, 0, 64, 160, 64)}
    for i, color in enumerate(("blue", "green", "mustard", "amber", "purple", "black", "gray", "white")):
        pieces[f"rug-diamond-{color}"] = cut(diamond, i % 4 * 96, i // 4 * 96, 96, 96)
    for name, (base, line) in PLAIN_RUGS.items():
        pieces[f"rug-plain-{name}"] = plain_rug(base, line, 128, 80)
        pieces[f"rug-plain-{name}-tall"] = plain_rug(base, line, 80, 128)
        pieces[f"rug-large-{name}"] = plain_rug(base, line, 224, 160)
        pieces[f"rug-large-{name}-tall"] = plain_rug(base, line, 160, 224)
    pieces["threshold"] = threshold(128)
    return {name: (image, None) for name, image in pieces.items()}


def build_furniture():
    return seating() | tables() | office() | wall() | rugs()


# ---------------------------------------------------------------- onde cada peça vai e onde se senta nela (também as das plantas)

ON_WALL = ("window-", "sign-", "painting-", "poster-", "landscape-", "still-", "flag-", "mirror-", "green-wall")
ON_WALL_NAMES = {"tv", "whiteboard", "dashboard", "clock", "kanban", "cork-board", "world-clocks", "exit-sign", "extinguisher"}


def place_of(name):
    if name.startswith("rug-") or name == "threshold":  # rentes ao chão
        return "rug"
    return "wall" if name in ON_WALL_NAMES or name.startswith(ON_WALL) else "floor"


# O ponto de quem senta, a partir do meio da base da peça, e para onde a pessoa olha.
SOFA_SEATS = {
    "front": [[-22, 8, "down"], [22, 8, "down"]],
    "back": [[-22, -12, "up"], [22, -12, "up"]],
    "right": [[6, -44, "right"], [6, -12, "right"]],
    "left": [[-6, -44, "left"], [-6, -12, "left"]],
}
CHAIR_SEATS = {"front": [[0, 2, "down"]], "right": [[4, 0, "right"]], "back": [[0, -4, "up"]], "left": [[-4, 0, "left"]]}


def seats_of(name):
    side = name.rsplit("-", 1)[-1]
    if name.startswith("sofa"):
        return SOFA_SEATS.get(side, SOFA_SEATS["front"])
    if name in ALREADY.values():  # as poltronas das plantas são vistas de costas
        return CHAIR_SEATS["back"]
    if name.startswith(("armchair-", "office-chair-")):
        return CHAIR_SEATS[side]
    if name.startswith(("beanbag-", "stool-")):
        return [[0, -4, "down"]]
    return [[0, 0, "down"]] if name.startswith("ottoman-") else []

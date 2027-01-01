"""Os visuais de escritório (#126): pisos, paredes, a porta de vidro e os móveis novos. Desenho próprio, no estilo do LPC, com
algumas peças dele. Onde cada coisa fica é com plans.py."""
import random

from PIL import Image, ImageDraw

from source import T, lpc, trim

FURNITURE = "Objects/Furniture/"


def rgb(color):
    return tuple(int(color[i:i + 2], 16) for i in (1, 3, 5)) + (255,)


def shade(c, d):
    return tuple(max(0, min(255, v + d)) for v in c[:3]) + (255,)


# ---------------------------------------------------------------- pisos: quatro blocos de 32 px cada

def carpet_tiles(base, seed):
    """Carpete em placas: o fio de cada placa vira um quarto de volta em relação à vizinha."""
    out = []
    rng = random.Random(seed)
    for turn in (0, 1):
        for _ in range(2):
            im = Image.new("RGBA", (T, T), shade(rgb(base), 3 if turn else -2))
            px = im.load()
            for a in range(0, T):
                for b in range(0, T, 2):
                    x, y = (a, b) if turn else (b, a)
                    if rng.random() < 0.42:
                        px[x, y] = shade(px[x, y], rng.choice((-7, -5, 5)))
            for i in range(T):
                px[i, T - 1] = shade(rgb(base), -11)
                px[T - 1, i] = shade(rgb(base), -11)
            out.append(im)
    return out


def concrete(base, seed):
    """Cimento queimado: uma placa de 64 px com manchas leves e junta fina."""
    rng = random.Random(seed)
    im = Image.new("RGBA", (64, 64), rgb(base))
    d = ImageDraw.Draw(im)
    for _ in range(26):
        x, y, w = rng.randrange(-6, 60), rng.randrange(-4, 60), rng.randrange(6, 20)
        d.ellipse((x, y, x + w, y + w // 2), fill=shade(rgb(base), rng.choice((-4, -3, 3, 4))))
    for _ in range(30):
        x, y = rng.randrange(64), rng.randrange(64)
        d.point((x, y), fill=shade(rgb(base), rng.choice((-12, 9))))
    d.line((0, 63, 63, 63), fill=shade(rgb(base), -20))
    d.line((63, 0, 63, 63), fill=shade(rgb(base), -20))
    d.line((0, 0, 62, 0), fill=shade(rgb(base), 9))
    d.line((0, 0, 0, 62), fill=shade(rgb(base), 9))
    return [im.crop((x, y, x + T, y + T)) for y in (0, T) for x in (0, T)]


def porcelain(base):
    """Porcelanato claro em placas de 64 px, com um brilho na diagonal."""
    im = Image.new("RGBA", (64, 64), rgb(base))
    d = ImageDraw.Draw(im)
    for k, c in ((18, 5), (19, 5), (20, 5), (26, 5), (70, 4), (71, 4)):
        d.line((k, 0, k - 64, 64), fill=shade(rgb(base), c))
    d.line((0, 63, 63, 63), fill=shade(rgb(base), -22))
    d.line((63, 0, 63, 63), fill=shade(rgb(base), -22))
    d.line((0, 0, 62, 0), fill=shade(rgb(base), 10))
    return [im.crop((x, y, x + T, y + T)) for y in (0, T) for x in (0, T)]


# ---------------------------------------------------------------- paredes (a face tem 64 px de altura e repete a cada 96)

def baseboard(face, color, h=6):
    d = ImageDraw.Draw(face)
    d.rectangle((0, 64 - h, face.width - 1, 63), fill=rgb(color))
    d.line((0, 64 - h, face.width - 1, 64 - h), fill=shade(rgb(color), 38))
    d.line((0, 63, face.width - 1, 63), fill=shade(rgb(color), -26))
    return face


def plain_wall(color, foot):
    face = Image.new("RGBA", (96, 64), rgb(color))
    d = ImageDraw.Draw(face)
    d.rectangle((0, 0, 95, 3), fill=shade(rgb(color), -24))
    d.rectangle((0, 4, 95, 5), fill=shade(rgb(color), -11))
    d.line((95, 6, 95, 57), fill=shade(rgb(color), -9))
    return baseboard(face, foot)


def brick_wall(foot):
    face = lpc("Structure/Walls/Brick Wall A.png").crop((96, 100, 192, 164))
    ImageDraw.Draw(face).rectangle((0, 0, 95, 2), fill=rgb("#4a2320"))
    return baseboard(face, foot)


def glass_wall(metal):
    """Divisória de vidro com perfil de metal: um painel a cada 32 px, faixa jateada na altura dos olhos."""
    face = Image.new("RGBA", (96, 64), rgb("#a9cdd8"))
    d = ImageDraw.Draw(face)
    for y in range(64):
        d.line((0, y, 95, y), fill=shade(rgb("#b9dbe3"), -y // 3))
    for x0 in (0, 32, 64):
        for k, w, c in ((22, 5, 20), (31, 2, 16)):
            for i in range(w):
                d.line((x0 + k + i, 3, x0 + k + i - 30, 63), fill=shade(rgb("#b9dbe3"), c))
    band = Image.new("RGBA", (96, 11), (236, 246, 248, 150))
    face.alpha_composite(band, (0, 27))
    d = ImageDraw.Draw(face)
    m = rgb(metal)
    for x0 in (0, 32, 64):
        d.rectangle((x0, 0, x0 + 1, 63), fill=m)
        d.line((x0 + 2, 3, x0 + 2, 58), fill=shade(m, 48))
    d.rectangle((0, 0, 95, 3), fill=m)
    d.line((0, 3, 95, 3), fill=shade(m, -22))
    d.rectangle((0, 58, 95, 63), fill=m)
    d.line((0, 58, 95, 58), fill=shade(m, 48))
    d.line((0, 63, 95, 63), fill=shade(m, -26))
    return face


def glass_leaf(colors):
    """A folha da esquerda da porta de vidro, vista de frente."""
    metal, light, glass = colors
    leaf = Image.new("RGBA", (27, 57), rgb(metal))
    d = ImageDraw.Draw(leaf)
    d.rectangle((3, 3, 25, 51), fill=rgb(glass))
    for y in range(3, 52):
        d.line((3, y, 25, y), fill=shade(rgb(glass), -y // 2))
    for i in range(4):
        d.line((20 + i, 3, 3 + i, 40), fill=shade(rgb(glass), 24))
    d.rectangle((3, 25, 25, 33), fill=shade(rgb(glass), 28))
    d.line((1, 1, 1, 55), fill=rgb(light))
    d.rectangle((21, 20, 22, 38), fill=rgb("#4a505c"))
    d.line((21, 20, 21, 38), fill=rgb("#eef2f3"))
    return leaf


# ---------------------------------------------------------------- móveis e enfeites novos

def skyline(w, h, seed, frame, blinds=0):
    """Janela com vista para a cidade."""
    rng = random.Random(seed)
    im = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(im)
    for y in range(h):
        k = y / h
        d.line((0, y, w, y), fill=(int(134 + 92 * k), int(190 + 44 * k), int(222 + 14 * k), 255))
    for x, y, r in ((w * .2, h * .24, 7), (w * .28, h * .2, 9), (w * .72, h * .32, 8)):
        d.ellipse((x - r, y - r // 3, x + r, y + r // 3), fill=(244, 250, 251, 255))
    for color, low, high in (("#9db7c8", .42, .72), ("#6d879c", .26, .56)):
        x = -rng.randrange(6)
        while x < w:
            bw, bh = rng.randrange(8, 15), int(h * rng.uniform(low, high))
            c = rgb(color)
            d.rectangle((x, h - bh, x + bw, h), fill=shade(c, rng.choice((-8, 0, 7))))
            d.line((x, h - bh, x, h), fill=shade(c, 18))
            for wy in range(h - bh + 3, h - 3, 4):
                for wx in range(x + 3, x + bw - 1, 3):
                    if rng.random() < .55:
                        d.point((wx, wy), fill=rgb("#f3e3a4") if rng.random() < .35 else shade(c, 34))
            x += bw + rng.randrange(0, 3)
    for y in range(3, 3 + blinds, 3):
        d.rectangle((2, y, w - 3, y + 1), fill=rgb("#e9ecea"))
        d.line((2, y + 2, w - 3, y + 2), fill=rgb("#b7bfc2"))
    f = rgb(frame)
    d.rectangle((0, 0, w - 1, h - 1), outline=f)
    d.rectangle((1, 1, w - 2, h - 2), outline=shade(f, 34))
    d.rectangle((2, 2, w - 3, h - 3), outline=f)
    n = max(2, round(w / 32))
    for i in range(1, n):
        x = round(w * i / n)
        d.rectangle((x - 1, 2, x, h - 2), fill=f)
        d.line((x + 1, 3, x + 1, h - 3), fill=shade(f, 34))
    out = Image.new("RGBA", (w + 4, h + 4))
    out.alpha_composite(im, (2, 0))
    d = ImageDraw.Draw(out)
    d.rectangle((0, h, w + 3, h + 2), fill=rgb("#dfe3e1"))
    d.line((0, h + 3, w + 3, h + 3), fill=rgb("#8b939b"))
    return out


def cubicle_back(fabric, w=126, h=38):
    im = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(im)
    f = rgb(fabric)
    d.rectangle((0, 0, w - 1, h - 1), fill=rgb("#5c6470"))
    d.rectangle((1, 1, w - 2, 4), fill=rgb("#d5dadb"))
    d.line((1, 4, w - 2, 4), fill=rgb("#a3abb2"))
    d.rectangle((1, 6, w - 2, h - 4), fill=f)
    d.line((1, 6, w - 2, 6), fill=shade(f, -20))
    for x in range(2, w - 2, 3):
        for y in range(8, h - 5, 3):
            d.point((x + (y // 3) % 2, y), fill=shade(f, 13))
    d.rectangle((w // 2 - 1, 1, w // 2, h - 2), fill=rgb("#8c959e"))
    d.line((1, h - 3, w - 2, h - 3), fill=rgb("#b5bcc1"))
    # recados presos no tecido
    for x, y, c in ((5, 10, "#fada54"), (14, 13, "#f4f4ee"), (5, 20, "#f492be")):
        d.rectangle((x, y, x + 6, y + 6), fill=rgb(c))
        d.line((x + 1, y + 7, x + 7, y + 7), fill=shade(f, -26))
    return im


def cubicle_side(fabric, depth=52):
    """A lateral baixa vista de cima: o topo de metal e, no fim, a frente de tecido."""
    im = Image.new("RGBA", (6, depth + 26))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 5, depth + 25), fill=rgb("#5c6470"))
    d.rectangle((1, 1, 4, depth), fill=rgb("#d5dadb"))
    d.line((4, 1, 4, depth), fill=rgb("#a3abb2"))
    d.rectangle((1, depth + 2, 4, depth + 22), fill=rgb(fabric))
    d.line((1, depth + 23, 4, depth + 23), fill=rgb("#b5bcc1"))
    return im


def counter(w, top, front, h=42):
    """Balcão da copa: tampo e portas."""
    im = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w - 1, h - 1), fill=rgb("#3c4250"))
    d.rectangle((1, 1, w - 2, 15), fill=rgb(top))
    d.line((1, 1, w - 2, 1), fill=shade(rgb(top), 14))
    d.rectangle((1, 16, w - 2, 18), fill=shade(rgb(top), -34))
    d.rectangle((1, 19, w - 2, h - 4), fill=rgb(front))
    for x in range(1, w - 6, 22):
        r = min(x + 20, w - 3)
        d.rectangle((x + 1, 21, r, h - 6), outline=shade(rgb(front), -22))
        d.line((x + 2, 22, r - 1, 22), fill=shade(rgb(front), 18))
        d.line((r - 4, 24, r - 4, 28), fill=rgb("#4a505c"))
    return im


def kitchen(top, front):
    im = Image.new("RGBA", (116, 64))
    im.alpha_composite(counter(116, top, front), (0, 22))
    maker = lpc("Objects/Small Items/Coffee Maker.png").crop((0, 0, 32, 32))
    im.alpha_composite(maker.crop(maker.getbbox()), (8, 5))
    d = ImageDraw.Draw(im)
    d.rectangle((44, 26, 66, 34), fill=rgb("#8b949c"), outline=rgb("#5c6470"))  # a cuba
    d.rectangle((46, 28, 64, 32), fill=rgb("#6c757f"))
    d.line((55, 20, 55, 27), fill=rgb("#dfe5e7"))
    d.line((55, 20, 59, 20), fill=rgb("#dfe5e7"))
    d.rectangle((82, 13, 108, 30), fill=rgb("#4a505c"), outline=rgb("#2b2f3b"))  # micro-ondas
    d.rectangle((84, 15, 100, 27), fill=rgb("#23273a"))
    d.line((86, 17, 91, 22), fill=rgb("#5c6b86"))
    for y in (16, 20, 24):
        d.point((104, y), fill=rgb("#8fe0a0"))
    for x in (31, 36):  # xícaras
        d.rectangle((x, 25, x + 3, 28), fill=rgb("#f4f4ee"))
        d.line((x, 29, x + 3, 29), fill=rgb("#a3abb2"))
    return im


def mug(d, x, y, c="#f4f4ee"):
    d.rectangle((x, y + 3, x + 10, y + 13), fill=rgb(c))
    d.rectangle((x + 11, y + 5, x + 13, y + 10), outline=rgb(c))
    d.line((x + 1, y + 13, x + 10, y + 13), fill=shade(rgb(c), -40))
    for i in (3, 7):
        d.line((x + i, y - 1, x + i, y + 1), fill=rgb(c))


def reception(top, front):
    im = Image.new("RGBA", (132, 56))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 12, 131, 55), fill=rgb("#2b2f3b"))
    d.rectangle((1, 13, 130, 24), fill=rgb(top))
    d.line((1, 13, 130, 13), fill=shade(rgb(top), 14))
    d.rectangle((1, 25, 130, 27), fill=shade(rgb(top), -36))
    d.rectangle((1, 28, 130, 52), fill=rgb(front))
    for x in range(4, 130, 5):
        d.line((x, 28, x, 52), fill=shade(rgb(front), -9))
    d.rectangle((1, 50, 130, 52), fill=shade(rgb(front), -24))
    d.rectangle((56, 31, 75, 48), fill=rgb("#3f7fe0"), outline=shade(rgb("#3f7fe0"), -50))
    mug(d, 59, 33)
    d.rectangle((92, 2, 114, 16), fill=rgb("#2b2f3b"))  # monitor, visto por trás
    d.rectangle((93, 3, 113, 14), fill=rgb("#4a505c"))
    d.rectangle((101, 17, 105, 19), fill=rgb("#2b2f3b"))
    d.rectangle((14, 15, 24, 21), fill=rgb("#f4f4ee"), outline=rgb("#a3abb2"))
    d.line((16, 17, 22, 17), fill=rgb("#6c757f"))
    d.ellipse((34, 14, 41, 20), fill=rgb("#d9b24a"), outline=rgb("#8a6a22"))  # campainha
    return im


FONT = {"W": ("10001", "10001", "10101", "11011", "10001"), "O": ("01110", "10001", "10001", "10001", "01110"), "R": ("11110", "10001", "11110", "10010", "10001"), "K": ("10010", "10100", "11000", "10100", "10010"),
        "F": ("11111", "10000", "11110", "10000", "10000"), "C": ("01111", "10000", "10000", "10000", "01111"), "E": ("11111", "10000", "11110", "10000", "11111"), "S": ("01111", "10000", "01110", "00001", "11110")}


def sign(text, color, scale=2):
    """Letreiro de metal na parede, com sombra."""
    im = Image.new("RGBA", (len(text) * 6 * scale + 24 + 2, 5 * scale + 10))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 17, 17), fill=rgb("#3f7fe0"), outline=shade(rgb("#3f7fe0"), -50))
    mug(d, 2, 2)
    for i, letter in enumerate(text):
        for y, row in enumerate(FONT[letter]):
            for x, on in enumerate(row):
                if on == "1":
                    px, py = 23 + (i * 6 + x) * scale, 4 + y * scale
                    d.rectangle((px + 1, py + 1, px + scale, py + scale), fill=(120, 128, 136, 150))
        for y, row in enumerate(FONT[letter]):
            for x, on in enumerate(row):
                if on == "1":
                    px, py = 23 + (i * 6 + x) * scale, 4 + y * scale
                    d.rectangle((px, py, px + scale - 1, py + scale - 1), fill=rgb(color))
    return im


def filing(n, color="#a6afb5"):
    im = Image.new("RGBA", (22 * n, 50))
    d = ImageDraw.Draw(im)
    c = rgb(color)
    for i in range(n):
        x = 22 * i
        d.rectangle((x, 0, x + 21, 49), fill=rgb("#4a505c"))
        d.rectangle((x + 1, 1, x + 20, 8), fill=shade(c, 28))
        for k in range(3):
            y = 10 + 13 * k
            d.rectangle((x + 1, y, x + 20, y + 11), fill=c)
            d.line((x + 1, y, x + 20, y), fill=shade(c, 24))
            d.line((x + 1, y + 11, x + 20, y + 11), fill=shade(c, -28))
            d.rectangle((x + 7, y + 6, x + 14, y + 7), fill=rgb("#5c6470"))
            d.rectangle((x + 8, y + 2, x + 13, y + 4), fill=rgb("#f4f4ee"))
    d.rectangle((3, 2, 12, 6), fill=rgb("#f4f4ee"), outline=rgb("#8b949c"))
    return im


def dashboard(frame=None):
    """TV na parede com os números do escritório; `frame`: uma moldura, com as cores de fora para dentro."""
    im = Image.new("RGBA", (70, 42))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 69, 41), fill=rgb("#15171f"))
    d.rectangle((2, 2, 67, 38), fill=rgb("#1f2740"))
    for i, (h, c) in enumerate(((8, "#5aa9e6"), (13, "#5aa9e6"), (10, "#5aa9e6"), (17, "#5aa9e6"), (21, "#7ddc91"))):
        d.rectangle((6 + i * 6, 34 - h, 9 + i * 6, 34), fill=rgb(c))
    d.line((5, 35, 36, 35), fill=rgb("#7c88a8"))
    d.line([(41, 20), (46, 16), (51, 18), (57, 10), (63, 7)], fill=rgb("#fada54"))
    d.line([(41, 21), (46, 17), (51, 19), (57, 11), (63, 8)], fill=rgb("#b98f2a"))
    for y, w in ((26, 22), (30, 15), (34, 19)):
        d.line((41, y, 41 + w, y), fill=rgb("#8f9dc4"))
    d.line((5, 6, 24, 6), fill=rgb("#dfe5f4"))
    d.point((66, 40), fill=rgb("#7ddc91"))
    for i, color in enumerate(frame or ()):
        d.rectangle((i, i, 69 - i, 41 - i), outline=rgb(color))
    return im


def clock():
    im = Image.new("RGBA", (17, 17))
    d = ImageDraw.Draw(im)
    d.ellipse((0, 0, 16, 16), fill=rgb("#3c4250"))
    d.ellipse((2, 2, 14, 14), fill=rgb("#f4f4ee"))
    d.line((8, 8, 8, 4), fill=rgb("#23273a"))
    d.line((8, 8, 11, 10), fill=rgb("#23273a"))
    d.point((8, 8), fill=rgb("#c84a44"))
    return im


def board_table(top, w=164, h=52):
    """Mesa de reunião grande, com notebook, papéis e o telefone de conferência."""
    im = Image.new("RGBA", (w, h + 8))
    d = ImageDraw.Draw(im)
    c = rgb(top)
    d.rounded_rectangle((3, 14, w - 4, h + 7), 10, fill=(24, 22, 34, 70))
    for x in (18, w - 34):
        d.rectangle((x, 34, x + 15, h + 2), fill=rgb("#3c4250"))
    d.rounded_rectangle((0, 0, w - 1, 40), 10, fill=shade(c, -46))
    d.rounded_rectangle((1, 0, w - 2, 34), 9, fill=shade(c, -18))
    d.rounded_rectangle((1, 0, w - 2, 32), 9, fill=c)
    d.line((10, 1, w - 11, 1), fill=shade(c, 26))
    for y, a, b in ((8, 14, 58), (15, 40, 120), (22, 20, 74), (27, 90, w - 16)):
        d.line((a, y, b, y), fill=shade(c, -8))
    cx = w // 2
    d.polygon([(cx - 9, 19), (cx, 11), (cx + 9, 19)], fill=rgb("#2b2f3b"))
    d.point((cx, 16), fill=rgb("#7ddc91"))
    for x, y in ((22, 6), (62, 21), (108, 7), (136, 20)):
        d.rectangle((x, y, x + 8, y + 6), fill=rgb("#f4f4ee"))
        d.line((x + 2, y + 2, x + 6, y + 2), fill=rgb("#8b949c"))
        d.line((x + 2, y + 4, x + 5, y + 4), fill=rgb("#8b949c"))
    return im


def low_table(top):
    im = Image.new("RGBA", (50, 24))
    d = ImageDraw.Draw(im)
    for x in (5, 42):
        d.rectangle((x, 14, x + 2, 22), fill=rgb("#3c4250"))
    d.rectangle((0, 0, 49, 15), fill=rgb("#4a505c"))
    d.rectangle((1, 1, 48, 12), fill=rgb(top))
    d.line((1, 1, 48, 1), fill=shade(rgb(top), 12))
    d.rectangle((8, 3, 17, 8), fill=rgb("#5aa9e6"))
    d.rectangle((11, 5, 20, 10), fill=rgb("#c84a44"))
    d.line((13, 7, 18, 7), fill=rgb("#f4f4ee"))
    d.rectangle((34, 4, 37, 7), fill=rgb("#f4f4ee"))
    return im


def stocked(machine):
    """A máquina de vendas do LPC vem com as prateleiras vazias: com latas e pacotes, dá para saber o que ela é."""
    im = machine.copy()
    d = ImageDraw.Draw(im)
    cans, packs = ("#c0473b", "#4f8fba", "#75a743", "#de9e41"), ("#e8c170", "#d6dfe3", "#a53030", "#73bed3")
    for row, shelf in enumerate((24, 30, 36, 42)):  # a linha de cada prateleira
        for i in range(6):
            color = (packs if row % 2 else cans)[(i // 2 + row) % 4]
            x = 4 + 3 * i
            d.rectangle((x, shelf - 4, x + 1, shelf - 1), fill=rgb(color))
            d.point((x, shelf - 4), fill=shade(rgb(color), 40))
    return im


def potted(leaves, pot, w=20, h=17):
    """A planta do LPC num vaso liso e quadrado."""
    leaves = leaves.crop(leaves.getbbox())
    im = Image.new("RGBA", (max(leaves.width, w), leaves.height + h - 6))
    d = ImageDraw.Draw(im)
    x, y = (im.width - w) // 2, leaves.height - 6
    c = rgb(pot)
    d.ellipse((x - 1, y + h - 5, x + w, y + h - 1), fill=(24, 22, 34, 70))
    d.rectangle((x, y, x + w - 1, y + h - 2), fill=shade(c, -52))
    d.rectangle((x + 1, y + 1, x + w - 2, y + h - 3), fill=c)
    d.rectangle((x + w - 6, y + 1, x + w - 2, y + h - 3), fill=shade(c, -16))
    d.rectangle((x + 2, y + 1, x + w - 3, y + 3), fill=rgb("#3b2b26"))
    im.alpha_composite(leaves, ((im.width - leaves.width) // 2, 0))
    return im


# ---------------------------------------------------------------- os visuais

# Os pisos da área das mesas que a pessoa escolhe (OFFICE_FLOORS do protocolo). Todos com o mesmo arranjo de blocos, de 2 colunas
# por 6 linhas: trocar de piso é somar uma diferença ao número do bloco.
FLOOR_COLS, FLOOR_ROWS = 2, 6


def carpet_at(blocks, x, y):
    return blocks[(x + y) % 2 * 2 + x % 2]


def slab_at(blocks, x, y):
    return blocks[y % 2 * 2 + x % 2]


def build_floors():
    """{id: os 12 blocos do piso, linha a linha}"""
    wood = lpc("Structure/Floor/Wood Floor A.png").crop((128, 0, 160, 96))
    planks = [wood.crop((0, T * i, T, T * i + T)) for i in range(3)]
    floors = {
        "carpet-gray": (carpet_tiles("#8d949c", 1), carpet_at),
        "carpet-blue": (carpet_tiles("#6b7f9c", 2), carpet_at),
        "concrete": (concrete("#a5a8a7", 5), slab_at),
        "porcelain": (porcelain("#d3d7d6"), slab_at),
        "wood": (planks, lambda blocks, x, y: blocks[y % 3]),
    }
    return {name: [at(blocks, x, y) for y in range(FLOOR_ROWS) for x in range(FLOOR_COLS)] for name, (blocks, at) in floors.items()}


# "border" e "fill" são o topo da parede: o recorte do "Plain Smooth Border" e a cor por baixo dele.
LOOKS = {
    "corporate": {"border": (0, 128), "fill": "#c3cacd", "metal": "#67717d", "door": "glass-light"},
    "studio": {"border": (0, 256), "fill": "#4a4b58", "metal": "#343541", "door": "glass-dark"},
}


def outer_wall(look):
    """A face das paredes de fora; as de dentro são de vidro."""
    return plain_wall("#e6e9e7", "#5c6878") if look == "corporate" else brick_wall("#2f303c")


def build_office_props():
    """Os móveis dos visuais de escritório, no formato de build_art.build_props()."""
    planter, sofa, armchair = lpc(FURNITURE + "Planter.png"), lpc(FURNITURE + "Seating/Sofa, Casual A.png"), lpc(FURNITURE + "Seating/Chair, Sofa A.png")
    tree, fern = planter.crop((64, 0, 96, 48)), planter.crop((128, 34, 160, 66))
    props = {
        "cubicle-back": (cubicle_back("#6f86a8"), [-63, -6, 126, 6]),
        "cubicle-half": (cubicle_back("#6f86a8", 82), [-41, -6, 82, 6]),
        "cubicle-side": (cubicle_side("#6f86a8"), [-3, -72, 6, 72]),
        "kitchen-white": (kitchen("#eef0ee", "#aab3ba"), [-58, -18, 116, 18]),
        "kitchen-dark": (kitchen("#b98a5c", "#3f4250"), [-58, -18, 116, 18]),
        "reception-white": (reception("#eef0ee", "#4d6285"), [-66, -26, 132, 26]),
        "reception-wood": (reception("#c89a68", "#3f4250"), [-66, -26, 132, 26]),
        "sign-dark": (sign("WORKFORCES", "#3c4658"), None),
        "sign-light": (sign("WORKFORCES", "#f1ead8"), None),
        "filing-2": (filing(2), [-22, -12, 44, 12]),
        "filing-3": (filing(3), [-33, -12, 66, 12]),
        "filing-2-dark": (filing(2, "#5d6472"), [-22, -12, 44, 12]),
        "dashboard": (dashboard(), None),
        "dashboard-wood": (dashboard(("#3b2416", "#8a5a34", "#6b4226")), None),
        "clock": (clock(), None),
        "board-table-dark": (board_table("#7a5a45"), [-80, -26, 160, 24]),
        "board-table-light": (board_table("#b98a5c"), [-80, -26, 160, 24]),
        "low-table-white": (low_table("#eef0ee"), [-24, -12, 48, 12]),
        "sofa-navy": (trim(sofa.crop((160, 128, 256, 192))), [-46, -20, 92, 20]),
        "sofa-leather": (trim(sofa.crop((320, 128, 416, 192))), [-46, -20, 92, 20]),
        "armchair-navy": (trim(armchair.crop((96, 160, 128, 192))), [-12, -8, 24, 8]),
        "armchair-leather": (trim(armchair.crop((96, 128, 128, 160))), [-12, -8, 24, 8]),
        "vending-navy": (stocked(trim(lpc(FURNITURE + "Vending Machine.png").crop((112, 0, 144, 64)))), [-16, -20, 32, 20]),
        "lamp-tall": (trim(lpc(FURNITURE + "Lighting, Floor.png").crop((0, 128, 32, 182))), [-6, -6, 12, 6]),
        "bin": (trim(lpc(FURNITURE + "Bin.png").crop((64, 64, 96, 96))), None),
        "fridge": (trim(lpc(FURNITURE + "Fridge.png").crop((0, 0, 32, 64))), [-14, -14, 28, 14]),
        "box": (trim(lpc("Objects/Small Items/Boxes.png").crop((32, 0, 64, 32))), None),
    }
    for tone, pot in (("white", "#e3e6e5"), ("dark", "#4a4b58")):
        props[f"tree-{tone}"] = (potted(tree, pot), [-10, -12, 20, 12])
        props[f"fern-{tone}"] = (potted(fern, pot), [-10, -12, 20, 12])
    # As janelas: a moldura, a largura e qual das duas vistas. Uma delas, na moldura clara, tem a persiana um pouco baixada.
    for name, frame in (("steel", "#67717d"), ("black", "#2f303c")):
        for width in (60, 92, 124):
            for view in (1, 2):
                props[f"window-{name}-{width}-{view}"] = (skyline(width, 44, view * 7 + width, frame, 8 if view == 2 and name == "steel" else 0), None)
    return props

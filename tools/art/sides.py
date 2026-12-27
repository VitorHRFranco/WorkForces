"""Os outros lados das peças de decorar (#127), para girar o que tem frente ou é comprido.

Um lado é outro desenho, não o mesmo virado: a arte é vista de cima e de frente. De lado, a peça mostra o tampo ao comprido e, embaixo,
a cabeceira. "right" olha para a direita (o que ela tem na frente aparece rente à borda direita), "left" para a esquerda, "back" está de
costas e "side" serve à peça igual dos dois lados. O recorte do LPC vale quando ele traz o lado; o resto é desenho próprio."""
import random

from PIL import Image, ImageDraw, ImageOps

from furniture import SHADOW, canvas, cut
from looks import FURNITURE, mug, rgb, shade
from source import lpc, trim

RUGS = FURNITURE + "Rugs/"


def both(image):
    """Os dois lados de uma peça sem mão: o esquerdo é o direito no espelho."""
    return {"right": image, "left": ImageOps.mirror(image)}


def tall_box(width, length, height, top, panel, outline):
    """Um móvel alto visto de lado, olhando para a direita: o tampo ao comprido e a cabeceira."""
    im, d = canvas(width + 1, length + height)
    d.rectangle((1, length + height - 5, width, length + height - 1), fill=SHADOW)
    d.rectangle((0, 0, width - 1, length + height - 3), fill=rgb(outline))
    d.rectangle((1, 1, width - 2, length - 1), fill=rgb(top))
    d.line((1, 1, width - 2, 1), fill=shade(rgb(top), 22))
    d.line((1, 1, 1, length - 1), fill=shade(rgb(top), 12))
    d.rectangle((1, length, width - 2, length + height - 4), fill=rgb(panel))
    d.line((1, length, width - 2, length), fill=shade(rgb(panel), -26))
    return im, d


# ---------------------------------------------------------------- armários e máquinas


def bookcase_side():
    rng = random.Random(5)
    im, d = tall_box(21, 50, 54, "#6b3c2e", "#442725", "#1a1213")
    d.rectangle((15, 2, 19, 48), fill=rgb("#2a1722"))  # as prateleiras, vistas de cima, com a lombada dos livros
    y = 3
    while y < 47:
        h = min(rng.choice((2, 2, 3)), 48 - y)
        d.rectangle((16, y, 18 + rng.randrange(2), y + h - 1), fill=rgb(rng.choice(("#8a2f1f", "#25562e", "#a16018", "#253a5e", "#6b6b78", "#c08a3a"))))
        y += h
    d.line((14, 1, 14, 49), fill=rgb("#7f4c31"))
    d.rectangle((3, 54, 15, 96), outline=rgb("#2a1722"))
    d.line((4, 55, 14, 55), fill=rgb("#6b3c2e"))
    d.line((4, 55, 4, 95), fill=rgb("#55302a"))
    d.rectangle((17, 51, 19, 100), fill=rgb("#55302a"))
    d.line((19, 51, 19, 100), fill=rgb("#7f4c31"))
    return im


def bookcase_back(front):
    im = front.copy()
    d = ImageDraw.Draw(im)
    w, h = im.size
    d.rectangle((1, 10, w - 2, h - 3), fill=rgb("#442725"))
    for x in range(1, w - 2, 10):
        d.line((x, 10, x, h - 3), fill=rgb("#2a1722"))
        d.line((x + 1, 10, x + 1, h - 3), fill=rgb("#55302a"))
    for y in (12, 38, h - 6):
        d.rectangle((1, y, w - 2, y + 2), fill=rgb("#55302a"))
        d.line((1, y + 3, w - 2, y + 3), fill=rgb("#2a1722"))
    return im


def rack_side():
    im, d = tall_box(28, 34, 48, "#4a505c", "#23273a", "#15171f")
    for y in range(6, 30, 4):  # a grelha do topo
        d.line((7, y, 18, y), fill=rgb("#23273a"))
    d.rectangle((24, 1, 26, 33), fill=rgb("#23273a"))
    for i, y in enumerate(range(4, 32, 4)):  # as luzes da frente, de relance
        d.point((26, y), fill=rgb(("#7ddc91", "#5aa9e6", "#7ddc91", "#fada54")[i % 4]))
    d.rectangle((4, 39, 21, 73), fill=rgb("#1a1c27"))
    for y in range(41, 73, 3):
        d.line((6, y, 19, y), fill=rgb("#343a4a"))
    d.rectangle((24, 35, 26, 78), fill=rgb("#343a4a"))
    for i, y in enumerate(range(38, 76, 5)):
        d.point((26, y), fill=rgb(("#7ddc91", "#5aa9e6", "#fada54")[i % 3]))
    return im


def rack_back():
    im, d = canvas(38, 66)
    d.rectangle((1, 60, 37, 65), fill=SHADOW)
    d.rectangle((0, 0, 35, 63), fill=rgb("#15171f"))
    d.rectangle((1, 1, 34, 7), fill=rgb("#4a505c"))
    d.line((1, 1, 34, 1), fill=rgb("#7c858f"))
    d.rectangle((1, 9, 34, 61), fill=rgb("#23273a"))
    d.rectangle((3, 11, 32, 59), fill=rgb("#1a1c27"))
    for i in range(8):  # as fontes, com o exaustor e o cabo de cada uma
        y = 12 + i * 6
        d.rectangle((4, y, 31, y + 4), fill=rgb("#2b3040"))
        d.rectangle((6, y + 1, 9, y + 3), fill=rgb("#15171f"))
        d.rectangle((12, y + 1, 15, y + 3), fill=rgb("#15171f"))
        d.point((19, y + 2), fill=rgb("#7ddc91"))
    for x, c in ((23, "#5aa9e6"), (25, "#fada54"), (27, "#c84a44"), (29, "#5aa9e6")):
        d.line((x, 12, x, 60), fill=rgb(c))
        d.line((x + 1, 12, x + 1, 60), fill=shade(rgb(c), -70))
    for y in (21, 39, 54):
        d.rectangle((22, y, 31, y + 1), fill=rgb("#15171f"))
    return im


def locker_side(color):
    im, d = tall_box(20, 46, 48, "#d5dadb", color, "#3c4250")
    c = rgb(color)
    for y in (16, 31):
        d.line((1, y, 18, y), fill=rgb("#a3abb2"))
    d.rectangle((17, 1, 18, 45), fill=shade(c, 10))  # as portas, de relance
    for y in (8, 23, 38):
        d.rectangle((18, y, 19, y + 3), fill=rgb("#23273a"))
    d.rectangle((3, 50, 14, 88), outline=shade(c, -26))
    d.line((4, 51, 13, 51), fill=shade(c, 24))
    d.rectangle((17, 47, 18, 90), fill=shade(c, -34))
    for y in (57, 80):
        d.rectangle((18, y, 19, y + 3), fill=rgb("#23273a"))
    return im


def locker_back(color):
    im, d = canvas(57, 62)
    c = rgb(color)
    d.rectangle((1, 57, 56, 61), fill=SHADOW)
    d.rectangle((0, 0, 55, 59), fill=rgb("#3c4250"))
    d.rectangle((1, 1, 54, 6), fill=rgb("#d5dadb"))
    d.line((1, 6, 54, 6), fill=rgb("#a3abb2"))
    for x in (1, 19, 37):
        d.rectangle((x, 8, x + 17, 57), fill=shade(c, -10), outline=shade(c, -40))
        d.line((x + 1, 9, x + 16, 9), fill=shade(c, 14))
        d.line((x + 1, 32, x + 16, 32), fill=shade(c, -30))
        d.line((x + 1, 33, x + 16, 33), fill=shade(c, 8))
        for y in (12, 53):
            d.point((x + 3, y), fill=shade(c, 40))
            d.point((x + 14, y), fill=shade(c, 40))
    return im


def filing_side(n, color):
    length = 18 * n
    im, d = tall_box(22, length, 41, "#c6cfd5" if color == "#a6afb5" else "#7f8896", color, "#4a505c")
    c = rgb(color)
    for i in range(n):  # as gavetas saem um pouco para a frente
        y = 1 + i * 18
        d.line((1, y + 17, 18, y + 17), fill=shade(c, -34))
        d.rectangle((18, y + 1, 20, y + 15), fill=c)
        d.rectangle((20, y + 5, 21, y + 10), fill=rgb("#23273a"))
    d.rectangle((4, 4, 12, 12), fill=rgb("#f4f4ee"), outline=rgb("#8b949c"))
    for k in range(3):
        y = length + 2 + 12 * k
        d.line((1, y + 11, 17, y + 11), fill=shade(c, -16))
        d.rectangle((18, y, 20, y + 10), fill=shade(c, 18))
        d.line((18, y + 11, 20, y + 11), fill=shade(c, -34))
        d.rectangle((20, y + 5, 21, y + 6), fill=rgb("#23273a"))
    return im


def filing_back(n, color):
    im, d = canvas(22 * n, 50)
    c = rgb(color)
    for i in range(n):
        x = 22 * i
        d.rectangle((x, 0, x + 21, 49), fill=rgb("#4a505c"))
        d.rectangle((x + 1, 1, x + 20, 8), fill=shade(c, 28))
        d.rectangle((x + 1, 10, x + 20, 47), fill=shade(c, -10))
        d.rectangle((x + 4, 14, x + 17, 43), outline=shade(c, -30))
        d.line((x + 5, 44, x + 17, 44), fill=shade(c, 20))
        d.line((x + 1, 10, x + 20, 10), fill=shade(c, 14))
    return im


def vending_side(top, body, dark):
    im, d = tall_box(30, 34, 46, top, body, "#0f1218")
    t, b = rgb(top), rgb(body)
    for x in (6, 9, 12, 15):
        d.line((x, 3, x, 8), fill=shade(t, -24))
    d.line((3, 31, 24, 31), fill=shade(t, 20))
    d.rectangle((26, 1, 28, 33), fill=rgb(dark))  # a vitrine acesa, de relance
    d.line((28, 5, 28, 24), fill=rgb("#8fb7c9"))
    d.line((28, 27, 28, 30), fill=rgb("#75a743"))
    d.rectangle((4, 39, 21, 67), outline=shade(b, -14))
    d.line((5, 40, 20, 40), fill=shade(b, 22))
    d.line((4, 40, 4, 66), fill=shade(b, 14))
    d.rectangle((1, 70, 28, 76), fill=rgb(dark))
    d.rectangle((25, 35, 28, 69), fill=shade(b, 14))
    d.line((28, 37, 28, 55), fill=rgb("#8fb7c9"))
    d.line((28, 58, 28, 61), fill=rgb("#75a743"))
    return im


def vending_back(top, body, dark):
    im, d = canvas(32, 64)
    t, b = rgb(top), rgb(body)
    d.rectangle((0, 0, 31, 63), fill=rgb("#0f1218"))
    d.rectangle((1, 1, 30, 15), fill=t)
    d.line((2, 14, 29, 14), fill=shade(t, 20))
    d.rectangle((1, 17, 30, 56), fill=b)
    d.rectangle((1, 58, 30, 62), fill=rgb(dark))
    d.rectangle((5, 21, 26, 34), fill=rgb(dark), outline=shade(b, 22))  # a grelha do motor
    for y in range(23, 34, 2):
        d.line((7, y, 24, y), fill=shade(b, 10))
    d.rectangle((5, 39, 26, 52), outline=shade(b, 16))
    for x, y in ((7, 41), (24, 41), (7, 50), (24, 50)):
        d.point((x, y), fill=rgb("#8b949c"))
    d.line([(12, 52), (12, 60), (4, 60)], fill=rgb("#8b949c"))
    return im


def fridge_back(front):
    im = front.copy()
    d = ImageDraw.Draw(im)
    w, h = im.size
    d.rectangle((1, 18, w - 2, h - 2), fill=rgb("#867272"))
    d.line((1, 18, w - 2, 18), fill=rgb("#c4b59f"))
    for y in range(23, 48, 4):  # a serpentina
        d.line((5, y, w - 6, y), fill=rgb("#4f4148"))
        d.point((5 if (y // 4) % 2 else w - 6, y + 1), fill=rgb("#4f4148"))
        d.point((5 if (y // 4) % 2 else w - 6, y + 2), fill=rgb("#4f4148"))
        d.point((5 if (y // 4) % 2 else w - 6, y + 3), fill=rgb("#4f4148"))
    d.rectangle((4, 51, w - 5, h - 4), fill=rgb("#2a1722"))
    for x in range(6, w - 6, 3):
        d.line((x, 53, x, h - 5), fill=rgb("#584a50"))
    return im


def copier_side(near):
    """A copiadora olhando para a direita; `near`: o classificador de folhas fica na ponta de cá (senão, na de lá)."""
    im, d = canvas(40, 74)
    light, mid, body, ink = rgb("#c7cfcc"), rgb("#a8b3b8"), rgb("#818e97"), rgb("#29253a")
    d.rectangle((3, 68, 38, 73), fill=SHADOW)
    d.rectangle((2, 2, 33, 71), fill=ink)
    d.rectangle((3, 3, 32, 48), fill=mid)
    d.rectangle((3, 49, 32, 70), fill=body)
    top, bottom = (3, 31) if near else (19, 48)
    d.rectangle((3, top, 24, bottom), fill=light, outline=rgb("#6a7587"))  # a tampa do vidro
    d.line((4, top + 1, 23, top + 1), fill=rgb("#e6ebe8"))
    d.rectangle((25, top + 4, 32, top + 20), fill=rgb("#4b4b60"))  # o painel, na frente
    d.rectangle((27, top + 6, 31, top + 13), fill=rgb("#253a5e"))
    d.line((27, top + 6, 31, top + 6), fill=rgb("#5aa9e6"))
    for y in (top + 16, top + 18):
        d.line((27, y, 31, y), fill=mid)
    s = 35 if near else 4
    d.rectangle((4, s, 31, s + 11), fill=rgb("#6a7587"), outline=ink)  # as bandejas de folhas
    for k in range(3):
        x = 6 + k * 8
        d.polygon([(x, s + 2), (x + 7, s + 1), (x + 8, s + 9), (x + 1, s + 10)], fill=rgb("#eef1ee"))
        d.line((x + 1, s + 10, x + 8, s + 9), fill=mid)
    d.rectangle((3, 49, 32, 50), fill=rgb("#4b4b60"))
    if near:  # a ponta de cá é a do classificador: folhas saindo e a porta
        d.rectangle((7, 53, 26, 58), fill=rgb("#4b4b60"))
        d.rectangle((9, 52, 24, 55), fill=rgb("#eef1ee"))
        d.line((9, 55, 24, 55), fill=mid)
        d.rectangle((6, 61, 27, 69), outline=rgb("#6a7587"))
        d.line((22, 64, 22, 66), fill=ink)
    else:
        for y in (54, 57, 60):
            d.line((7, y, 20, y), fill=rgb("#6a7587"))
        d.rectangle((6, 64, 27, 69), outline=rgb("#6a7587"))
    d.rectangle((33, 53, 35, 58), fill=light, outline=ink)  # as gavetas de papel, na frente
    d.rectangle((33, 62, 35, 67), fill=light, outline=ink)
    return im


def copier_back(front):
    im = ImageOps.mirror(front)
    d = ImageDraw.Draw(im)
    w, h = im.size
    # O corpo, agora à esquerda: some o painel e aparece a chapa de trás, com a grelha e o cabo.
    d.rectangle((1, 16, 27, h - 3), fill=rgb("#818e97"), outline=rgb("#29253a"))
    d.line((2, 17, 26, 17), fill=rgb("#c7cfcc"))
    d.rectangle((4, 21, 24, 32), outline=rgb("#6a7587"))
    for y in range(23, 32, 2):
        d.line((6, y, 15, y), fill=rgb("#4b4b60"))
    d.line((1, 35, 27, 35), fill=rgb("#6a7587"))
    d.rectangle((18, 24, 22, 28), fill=rgb("#29253a"))
    d.line([(20, 28), (20, 41), (10, 41)], fill=rgb("#29253a"))
    return im


def flipchart_side():
    im, d = canvas(24, 60)
    d.ellipse((3, 53, 22, 59), fill=SHADOW)
    leg = rgb("#4a505c")
    d.line((11, 6, 3, 56), fill=leg, width=2)  # a perna de trás
    d.line((13, 6, 19, 56), fill=leg, width=2)
    d.line((8, 38, 17, 38), fill=leg)
    # A prancheta quase de perfil, com a folha voltada para a direita.
    d.polygon([(11, 0), (14, 0), (19, 42), (16, 42)], fill=rgb("#4a505c"))
    d.line((14, 2, 19, 41), fill=rgb("#f7f7f2"), width=1)
    d.line((15, 3, 20, 40), fill=rgb("#f7f7f2"), width=1)
    d.line((15, 5, 19, 37), fill=rgb("#cfd6da"), width=1)
    d.rectangle((10, 0, 15, 2), fill=rgb("#8b949c"))
    d.rectangle((16, 42, 21, 43), fill=rgb("#4a505c"))
    d.point((20, 41), fill=rgb("#c84a44"))
    return im


def flipchart_back():
    im, d = canvas(38, 58)
    d.ellipse((4, 51, 34, 57), fill=SHADOW)
    for a, b in (((9, 36), (3, 55)), ((28, 36), (34, 55))):
        d.line((*a, *b), fill=rgb("#4a505c"), width=2)
    d.rectangle((3, 0, 34, 41), fill=rgb("#4a505c"))
    d.rectangle((4, 1, 33, 40), fill=rgb("#8b949c"))
    d.rectangle((5, 2, 32, 39), fill=rgb("#7c858f"))
    d.line((5, 2, 32, 2), fill=rgb("#a3abb2"))
    d.rectangle((5, 18, 32, 20), fill=rgb("#67717d"))
    d.line((18, 6, 18, 52), fill=rgb("#4a505c"), width=2)  # a perna de trás, por cima
    d.rectangle((15, 5, 21, 8), fill=rgb("#3c4250"))
    return im


# ---------------------------------------------------------------- balcões


def bench(length, depth, panel, top, front, end):
    """Um balcão visto de lado: o tampo ao comprido e a cabeceira. `end` risca a cabeceira."""
    im, d = canvas(depth + 1, length + panel + 16)
    y = 16  # folga em cima para o que fica sobre a ponta de lá
    b = y + length + panel
    d.rectangle((0, y, depth - 1, b - 1), fill=rgb("#2b2f3b"))
    d.rectangle((1, y + 1, depth - 2, y + length - 1), fill=rgb(top))
    d.line((1, y + 1, depth - 2, y + 1), fill=shade(rgb(top), 14))
    d.line((1, y + 1, 1, y + length - 1), fill=shade(rgb(top), 10))
    d.rectangle((1, y + length, depth - 2, y + length + 2), fill=shade(rgb(top), -36))
    d.rectangle((1, y + length + 3, depth - 2, b - 4), fill=rgb(front))
    end(d, y + length + 3, b - 4)
    d.rectangle((1, b - 4, depth - 2, b - 2), fill=shade(rgb(front), -24))
    return im, d, y


def monitor_side(d, x, y, screen):
    """O monitor de perfil no balcão; `screen` é o lado da tela: 1 à direita, -1 à esquerda."""
    d.rectangle((x - 3, y + 15, x + 5, y + 17), fill=rgb("#2b2f3b"))
    d.rectangle((x, y, x + 3, y + 15), fill=rgb("#2b2f3b"))
    d.rectangle((x + 1, y + 1, x + 2, y + 14), fill=rgb("#4a505c"))
    d.line((x + 3 if screen > 0 else x, y + 2, x + 3 if screen > 0 else x, y + 13), fill=rgb("#8fc4e8"))


def reception_side(top, front, facing):
    """O balcão olhando para um lado; quem atende fica do outro, e as coisas dele também."""
    right = facing == "right"

    def end(d, y0, y1):
        for x in range(4, 27, 5):
            d.line((x, y0, x, y1), fill=shade(rgb(front), -9))

    im, d, y = bench(100, 28, 31, top, front, end)
    edge = 25 if right else 1
    d.rectangle((edge, y + 1, edge + 1, y + 99), fill=shade(rgb(top), -20))  # a quina da frente
    screen, paper, bell = (22, 78, 60) if right else (74, 12, 34)
    monitor_side(d, 9 if right else 15, y + screen - 14, -1 if right else 1)
    keys = 4 if right else 21
    d.rectangle((keys, y + screen - 11, keys + 3, y + screen + 3), fill=rgb("#4a505c"))
    d.line((keys + 1, y + screen - 10, keys + 1, y + screen + 2), fill=rgb("#a3abb2"))
    d.rectangle((9, y + paper, 16, y + paper + 10), fill=rgb("#f4f4ee"), outline=rgb("#a3abb2"))
    d.line((11, y + paper + 3, 14, y + paper + 3), fill=rgb("#6c757f"))
    d.line((11, y + paper + 6, 14, y + paper + 6), fill=rgb("#6c757f"))
    d.ellipse((11, y + bell, 18, y + bell + 6), fill=rgb("#d9b24a"), outline=rgb("#8a6a22"))
    return im


def reception_back(top, front):
    im, d = canvas(132, 56)
    c = rgb(front)
    d.rectangle((0, 12, 131, 55), fill=rgb("#2b2f3b"))
    d.rectangle((1, 13, 130, 24), fill=rgb(top))
    d.line((1, 13, 130, 13), fill=shade(rgb(top), 14))
    d.rectangle((1, 25, 130, 27), fill=shade(rgb(top), -36))
    d.rectangle((1, 28, 130, 52), fill=shade(c, -14))
    d.rectangle((24, 28, 88, 52), fill=shade(c, -42))  # o vão das pernas
    d.line((24, 28, 88, 28), fill=shade(c, -58))
    for x in (3, 92, 111):  # as gavetas
        for y in (30, 38, 45):
            d.rectangle((x, y, x + 17, y + 6), fill=c, outline=shade(c, -36))
            d.line((x + 6, y + 3, x + 11, y + 3), fill=rgb("#a3abb2"))
    d.rectangle((1, 53, 130, 54), fill=shade(c, -34))
    d.rectangle((17, 0, 41, 15), fill=rgb("#15171f"))  # o monitor, agora de frente
    d.rectangle((18, 1, 40, 13), fill=rgb("#24507a"))
    d.line((20, 4, 32, 4), fill=rgb("#cfe6f7"))
    d.line((20, 7, 37, 7), fill=rgb("#8fc4e8"))
    d.line((20, 10, 28, 10), fill=rgb("#8fc4e8"))
    d.rectangle((27, 16, 31, 18), fill=rgb("#2b2f3b"))
    d.rectangle((19, 19, 38, 22), fill=rgb("#4a505c"))
    d.line((20, 20, 37, 20), fill=rgb("#a3abb2"))
    d.rectangle((107, 15, 117, 21), fill=rgb("#f4f4ee"), outline=rgb("#a3abb2"))
    d.line((109, 17, 115, 17), fill=rgb("#6c757f"))
    d.ellipse((90, 14, 97, 20), fill=rgb("#d9b24a"), outline=rgb("#8a6a22"))
    return im


def kitchen_side(top, front, facing):
    right = facing == "right"
    f = rgb(front)

    def end(d, y0, y1):
        d.rectangle((3, y0 + 2, 22, y1 - 2), outline=shade(f, -22))
        d.line((4, y0 + 3, 21, y0 + 3), fill=shade(f, 18))

    im, d, y = bench(88, 26, 23, top, front, end)
    edge = 23 if right else 1
    d.rectangle((edge, y + 1, edge + 1, y + 87), fill=shade(rgb(top), -20))
    for k in range(4):  # os puxadores das portas, de relance
        d.line((25 if right else 0, y + 8 + k * 22, 25 if right else 0, y + 12 + k * 22), fill=rgb("#a3abb2"))
    coffee, sink, cups, oven = (69, 32, 49, 4) if right else (2, 33, 23, 61)
    d.rectangle((6, y + sink, 19, y + sink + 14), fill=rgb("#8b949c"), outline=rgb("#5c6470"))  # a cuba
    d.rectangle((8, y + sink + 2, 17, y + sink + 12), fill=rgb("#6c757f"))
    tap = 4 if right else 21
    d.rectangle((tap - 1, y + sink + 5, tap + 1, y + sink + 8), fill=rgb("#a3abb2"))
    d.line((tap, y + sink + 6, tap + (7 if right else -7), y + sink + 6), fill=rgb("#dfe5e7"))
    o = y + oven  # o micro-ondas de perfil
    d.rectangle((5, o - 8, 20, o + 20), fill=rgb("#2b2f3b"))
    d.rectangle((6, o - 7, 19, o + 9), fill=rgb("#5c6470"))
    d.rectangle((6, o + 10, 19, o + 19), fill=rgb("#4a505c"))
    d.line((19 if right else 6, o - 7, 19 if right else 6, o + 19), fill=rgb("#23273a"))
    for k in (12, 14, 16):
        d.line((9, o + k, 15, o + k), fill=rgb("#343a4a"))
    m = y + coffee  # a cafeteira de perfil: o corpo atrás, o bico e a xícara na frente
    s = 1 if right else -1
    back = 6 if right else 19
    at = lambda a, b: tuple(sorted((back + s * a, back + s * b)))
    x0, x1 = at(0, 8)
    d.rectangle((x0, m - 10, x1, m + 16), fill=rgb("#1b192b"))
    d.line((x0, m - 10, x1, m - 10), fill=rgb("#4b4b60"))
    d.rectangle((x0 + 1, m - 13, x1 - 1, m - 11), fill=rgb("#603429"))
    x0, x1 = at(8, 12)
    d.rectangle((x0, m - 8, x1, m), fill=rgb("#29253a"))
    d.rectangle((x0, m + 13, x1, m + 16), fill=rgb("#818e97"))
    x0, x1 = at(9, 11)
    d.rectangle((x0, m + 8, x1, m + 12), fill=rgb("#f4f4ee"))
    cup = 16 if right else 8
    d.rectangle((cup, y + cups, cup + 3, y + cups + 3), fill=rgb("#f4f4ee"))
    d.line((cup, y + cups + 4, cup + 3, y + cups + 4), fill=rgb("#a3abb2"))
    return im


def kitchen_back(top, front):
    im, d = canvas(116, 64)
    f = rgb(front)
    d.rectangle((0, 22, 115, 63), fill=rgb("#3c4250"))
    d.rectangle((1, 23, 114, 37), fill=rgb(top))
    d.line((1, 23, 114, 23), fill=shade(rgb(top), 14))
    d.rectangle((1, 38, 114, 40), fill=shade(rgb(top), -34))
    d.rectangle((1, 41, 114, 60), fill=shade(f, -8))
    for x in (1, 39, 77):
        d.rectangle((x + 1, 43, min(x + 37, 113), 58), outline=shade(f, -26))
        d.line((x + 2, 44, min(x + 36, 112), 44), fill=shade(f, 10))
    d.rectangle((49, 26, 71, 34), fill=rgb("#8b949c"), outline=rgb("#5c6470"))
    d.rectangle((51, 28, 69, 32), fill=rgb("#6c757f"))
    d.line((60, 24, 60, 33), fill=rgb("#dfe5e7"))
    d.rectangle((7, 13, 33, 30), fill=rgb("#4a505c"), outline=rgb("#2b2f3b"))  # as costas do micro-ondas
    for y in (17, 19, 21, 23):
        d.line((11, y, 22, y), fill=rgb("#2b2f3b"))
    d.rectangle((26, 24, 29, 27), fill=rgb("#23273a"))
    d.rectangle((93, 6, 107, 32), fill=rgb("#1b192b"))  # e as da cafeteira
    d.rectangle((95, 5, 105, 8), fill=rgb("#603429"))
    d.line((93, 10, 107, 10), fill=rgb("#4b4b60"))
    d.rectangle((96, 14, 104, 27), outline=rgb("#343043"))
    for x in (76, 81):
        d.rectangle((x, 25, x + 3, 28), fill=rgb("#f4f4ee"))
        d.line((x, 29, x + 3, 29), fill=rgb("#a3abb2"))
    return im


# ---------------------------------------------------------------- mesas, jogos e floreira


def low_table_side(top):
    im, d = canvas(28, 48)
    for x in (4, 21):
        d.rectangle((x, 37, x + 2, 46), fill=rgb("#3c4250"))
    d.rectangle((0, 0, 27, 39), fill=rgb("#4a505c"))
    d.rectangle((1, 1, 26, 36), fill=rgb(top))
    d.line((1, 1, 26, 1), fill=shade(rgb(top), 12))
    d.rectangle((6, 6, 15, 13), fill=rgb("#5aa9e6"))
    d.rectangle((9, 9, 18, 16), fill=rgb("#c84a44"))
    d.line((11, 12, 16, 12), fill=rgb("#f4f4ee"))
    d.rectangle((12, 26, 15, 29), fill=rgb("#f4f4ee"))
    d.line((12, 30, 15, 30), fill=rgb("#a3abb2"))
    return im


def pingpong_side():
    im, d = canvas(62, 104)
    c = rgb("#2f6fa8")
    d.rectangle((4, 92, 60, 102), fill=SHADOW)
    for x in (6, 50):
        d.rectangle((x, 86, x + 4, 101), fill=rgb("#3c4250"))
    d.rectangle((2, 0, 59, 91), fill=rgb("#1d2a3c"))
    d.rectangle((3, 1, 58, 86), fill=c)
    d.rectangle((3, 87, 58, 90), fill=shade(c, -44))
    d.rectangle((3, 1, 58, 86), outline=rgb("#eef0ee"))
    d.line((30, 1, 30, 86), fill=shade(c, 60))
    d.rectangle((0, 38, 61, 46), fill=rgb("#3c4250"))  # a rede, atravessada
    d.rectangle((1, 39, 60, 45), fill=(214, 222, 226, 255))
    for x in range(2, 60, 3):
        d.line((x, 41, x, 45), fill=rgb("#8b949c"))
    d.line((1, 39, 60, 39), fill=rgb("#ffffff"))
    for x, y, k in ((14, 14, "#c84a44"), (38, 64, "#23273a")):
        d.ellipse((x, y, x + 8, y + 8), fill=rgb(k))
        d.rectangle((x + 7, y + 7, x + 9, y + 10), fill=rgb("#c89a68"))
    d.rectangle((36, 27, 37, 28), fill=rgb("#ffffff"))
    return im


def foosball_side():
    im, d = canvas(62, 78)
    d.rectangle((9, 66, 56, 76), fill=SHADOW)
    for x in (11, 46):
        d.rectangle((x, 60, x + 5, 74), fill=rgb("#3b2b26"))
    d.rectangle((7, 0, 54, 66), fill=rgb("#3b2b26"))
    d.rectangle((8, 1, 53, 57), fill=rgb("#7a4a30"))
    d.rectangle((8, 58, 53, 65), fill=rgb("#5d3726"))
    d.rectangle((12, 5, 49, 53), fill=rgb("#3f9a5a"))
    d.rectangle((12, 5, 49, 53), outline=rgb("#2c6e41"))
    d.line((13, 29, 48, 29), fill=rgb("#dff0e2"))
    d.ellipse((25, 24, 35, 34), outline=rgb("#dff0e2"))
    for i, y in enumerate((11, 21, 38, 48)):  # os bastões agora vão de lado a lado
        d.line((2, y, 59, y), fill=rgb("#cfd6da"))
        x = 57 if i % 2 else 0
        d.rectangle((x, y - 1, x + 4, y + 1), fill=rgb("#23273a"))
        for px in ((20, 30, 40) if i in (1, 2) else (25, 35)):
            d.rectangle((px - 2, y - 3, px + 2, y + 1), fill=rgb("#c84a44" if i % 2 else "#3f7fe0"))
    d.point((32, 30), fill=rgb("#ffffff"))
    return im


def foliage(plant):
    """Só as folhas e as flores de uma planta do LPC: sai o vaso de porcelana, que é claro, azul ou cinza."""
    im = plant.copy()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = im.getpixel((x, y))
            leaf, flower, shadow = g > r and g > b and b < 100, r > g + 40 and r > 120, max(r, g, b) < 70
            if a and not (leaf or flower or shadow):
                im.putpixel((x, y), (0, 0, 0, 0))
    return trim(im)


def planter_side(leaves):
    """A floreira de madeira pela ponta: mais estreita e mais comprida, com as folhas por cima."""
    im, d = canvas(32, 58)
    d.rectangle((6, 12, 25, 57), fill=rgb("#1a1213"))
    d.rectangle((7, 13, 24, 44), fill=rgb("#7f4c31"))
    d.rectangle((9, 15, 22, 42), fill=rgb("#2a1722"))  # a terra
    d.line((7, 13, 24, 13), fill=rgb("#ad844f"))
    d.rectangle((7, 45, 24, 55), fill=rgb("#603429"))
    d.line((7, 45, 24, 45), fill=rgb("#a16018"))
    d.line((9, 50, 22, 50), fill=rgb("#442725"))
    for x in (7, 23):
        d.rectangle((x, 45, x + 1, 56), fill=rgb("#7f4c31"))
    x = (32 - leaves.width) // 2
    tufts = 2 if leaves.height > 24 else 3
    for i in range(tufts):
        im.alpha_composite(leaves, (x, max(0, 46 - leaves.height - (tufts - 1 - i) * 12)))
    return im


# ---------------------------------------------------------------- as peças: {nome: (imagem, bloqueio)}


def standing(width, length):
    """O chão de uma peça de lado: comprida para o fundo."""
    return [-width // 2, -length, width, length]


def cabinets(fronts):
    vending = {"vending": ("#544148", "#3b2b33", "#221b22"), "vending-navy": ("#343043", "#29253a", "#1b192b")}
    pieces = {}

    def add(name, sides, back, width, length, solid):
        for side, image in sides.items():
            pieces[f"{name}-{side}"] = (image, standing(width, length))
        pieces[f"{name}-back"] = (back, solid)

    add("bookcase", both(bookcase_side()), bookcase_back(fronts["bookcase"]), 20, 48, [-32, -16, 64, 16])
    add("rack", both(rack_side()), rack_back(), 26, 32, [-18, -16, 36, 16])
    for name, color in (("locker-blue", "#6f86a8"), ("locker-color", "#d9824a")):
        add(name, both(locker_side(color)), locker_back(color), 20, 44, [-28, -14, 56, 14])
    for name, n, color in (("filing-2", 2, "#a6afb5"), ("filing-3", 3, "#a6afb5"), ("filing-2-dark", 2, "#5d6472")):
        add(name, both(filing_side(n, color)), filing_back(n, color), 20, 18 * n - 2, [-11 * n, -12, 22 * n, 12])
    for name, tones in vending.items():
        add(name, both(vending_side(*tones)), vending_back(*tones), 28, 32, [-16, -20, 32, 20])
    add("copier", {"right": copier_side(True), "left": ImageOps.mirror(copier_side(False))}, copier_back(fronts["copier"]), 32, 44, [-28, -18, 56, 18])
    add("flipchart", both(flipchart_side()), flipchart_back(), 16, 14, [-14, -8, 28, 8])
    fridge = lpc(FURNITURE + "Fridge.png")
    front = cut(fridge, 32, 0, 32, 64)
    pieces["fridge-front"] = (front, [-16, -14, 32, 14])
    pieces["fridge-left"] = (cut(fridge, 64, 0, 32, 64), [-14, -14, 28, 14])
    pieces["fridge-back"] = (fridge_back(front), [-16, -14, 32, 14])
    water = lpc(FURNITURE + "Water Cooler.png")
    for side, x in (("front", 32), ("left", 64), ("back", 96)):
        pieces[f"water-cooler-{side}"] = (cut(water, x, 0, 32, 64), [-10, -10, 20, 10])
    return pieces


def counters():
    pieces = {}
    for name, top, front in (("reception-white", "#eef0ee", "#4d6285"), ("reception-wood", "#c89a68", "#3f4250")):
        for side in ("right", "left"):
            pieces[f"{name}-{side}"] = (trim(reception_side(top, front, side)), standing(28, 100))
        pieces[f"{name}-back"] = (reception_back(top, front), [-66, -26, 132, 26])
    for name, top, front in (("kitchen-white", "#eef0ee", "#aab3ba"), ("kitchen-dark", "#b98a5c", "#3f4250")):
        for side in ("right", "left"):
            pieces[f"{name}-{side}"] = (trim(kitchen_side(top, front, side)), standing(26, 86))
        pieces[f"{name}-back"] = (kitchen_back(top, front), [-58, -18, 116, 18])
    return pieces


def tables(woods):
    planter, end_table = lpc(FURNITURE + "Planter.png"), lpc(FURNITURE + "End Table.png")
    pieces = {
        "coffee-table-side": (cut(lpc(FURNITURE + "Table, Ornate Wood.png"), 70, 0, 24, 48), [-8, -30, 16, 30]),
        "low-table-white-side": (low_table_side("#eef0ee"), [-13, -36, 26, 36]),
        "pingpong-side": (pingpong_side(), [-28, -84, 56, 84]),
        "foosball-side": (foosball_side(), [-24, -56, 48, 56]),
        "planter-fern-side": (planter_side(foliage(planter.crop((128, 34, 160, 66)))), [-10, -32, 20, 32]),
        "planter-flowers-side": (planter_side(foliage(planter.crop((128, 0, 160, 24)))), [-10, -32, 20, 32]),
    }
    for i, name in enumerate(woods):
        pieces[f"end-table-{name}-side"] = (cut(end_table, 32, i * 32, 32, 32), [-9, -10, 18, 10])
    return pieces


def rugs(fronts):
    """Um tapete deitado no chão gira de verdade: o mesmo desenho, a um quarto de volta."""
    names = [name for name in fronts if name.startswith(("rug-diamond-", "rug-vine-"))]
    return {f"{name}-side": (fronts[name].transpose(Image.Transpose.ROTATE_90), None) for name in names}


def build_sides(props, woods):
    """Os lados que faltam às peças já prontas de `props` ({nome: (imagem, bloqueio)})."""
    fronts = {name: image for name, (image, _) in props.items()}
    return cabinets(fronts) | counters() | tables(woods) | rugs(fronts)

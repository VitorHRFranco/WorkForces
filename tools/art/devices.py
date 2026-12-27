"""Os aparelhos de som do lounge (#125), em cima das mesas de centro: desenho próprio, em quatro quadros que o app passa enquanto a
música toca. Cada peça é `music-<aparelho>-<mesa>`, e os outros quadros dela têm `-1`, `-2` e `-3` no fim."""
from PIL import Image, ImageDraw

from looks import rgb

W, H = 26, 20
FRAMES = 4
# A mesa de cada peça, e quanto a base do aparelho fica acima da base dela.
TABLES = {"wood": ("coffee-table", 14), "white": ("low-table-white", 11)}
# O mesmo pé nas duas mesas: trocar de aparelho nunca fecha um caminho.
SOLID = [-22, -12, 44, 12]


def blank():
    image = Image.new("RGBA", (W, H))
    return image, ImageDraw.Draw(image)


def outline(d, box, color):
    """O contorno com os cantos arredondados."""
    x0, y0, x1, y1 = box
    for line in ((x0 + 1, y0, x1 - 1, y0), (x0 + 1, y1, x1 - 1, y1), (x0, y0 + 1, x0, y1 - 1), (x1, y0 + 1, x1, y1 - 1)):
        d.line(line, fill=rgb(color))


# O disco, visto de cima e meio de lado: a largura de cada linha, e onde a luz bate nele em cada quadro.
DISC = (6, 10, 12, 14, 14, 14, 14, 12, 10, 6)
DISC_SHINE = (
    ((-4, -2), (-5, -1), (4, 2), (5, 1)),
    ((-1, -4), (0, -4), (0, 4), (1, 4)),
    ((4, -2), (5, -1), (-4, 2), (-5, 1)),
    ((-6, 0), (-5, 0), (5, 0), (6, 0)),
)


def vinyl(frame):
    """O toca-discos: a caixa de madeira aberta, o disco e o braço."""
    im, d = blank()
    d.rectangle((1, 1, 24, 14), fill=rgb("#8a4f2d"))
    d.line((1, 1, 24, 1), fill=rgb("#b87343"))
    d.line((1, 2, 1, 14), fill=rgb("#a5623a"))
    d.line((24, 2, 24, 14), fill=rgb("#6d3c22"))
    d.rectangle((1, 15, 24, 18), fill=rgb("#5b301b"))
    d.line((1, 15, 24, 15), fill=rgb("#74412a"))
    d.point([(4, 17), (6, 17)], fill=rgb("#e9c46a"))
    d.rectangle((17, 16, 22, 17), fill=rgb("#3a1f13"))
    outline(d, (0, 0, 25, 19), "#3a1f13")
    cx, top = 9, 3
    for i, w in enumerate(DISC):
        d.line((cx - w // 2 + 1, top + i, cx + w // 2, top + i), fill=rgb("#17161d"))
    for i in (2, 7):
        d.line((cx - 3, top + i, cx + 4, top + i), fill=rgb("#2b2934"))
    for x, y in DISC_SHINE[frame]:
        d.point((cx + x + (x >= 0), top + 4 + y + (y >= 0)), fill=rgb("#8d8a9c"))
    d.rectangle((cx - 1, top + 3, cx + 2, top + 6), fill=rgb("#e2513c"))
    d.point((cx + (0, 1, 1, 0)[frame], top + (4, 4, 5, 5)[frame]), fill=rgb("#ffe9c9"))
    d.rectangle((20, 3, 22, 5), fill=rgb("#c9ccd4"))
    d.point((21, 4), fill=rgb("#6b7080"))
    d.line((21, 6, 21, 9), fill=rgb("#e6e8ee"))
    d.line((20, 10, 18, 11), fill=rgb("#e6e8ee"))
    d.rectangle((15, 11, 17, 12), fill=rgb("#c9ccd4"))
    return im


def radio(frame):
    """O rádio de madeira: a antena, a grade do som e o mostrador, em que o ponteiro anda."""
    im, d = blank()
    d.line((19, 4, 24, 0), fill=rgb("#c9ccd4"))
    d.point((24, 0), fill=rgb("#f3f4f8"))
    d.rectangle((2, 5, 23, 18), fill=rgb("#9c5a32"))
    d.rectangle((2, 5, 23, 7), fill=rgb("#c47d4a"))
    d.line((2, 5, 23, 5), fill=rgb("#dc9860"))
    d.line((2, 18, 23, 18), fill=rgb("#6d3c22"))
    outline(d, (1, 4, 24, 19), "#3a1f13")
    d.rectangle((4, 9, 12, 16), fill=rgb("#ecdcb4"))
    for y in (10, 12, 14, 16):
        d.line((4, y, 12, y), fill=rgb("#b99a68"))
    d.rectangle((14, 9, 21, 12), fill=rgb("#ffd979"))
    d.line((14, 9, 21, 9), fill=rgb("#fff0b8"))
    d.line((14, 12, 21, 12), fill=rgb("#d9a441"))
    needle = 16 + (0, 1, 2, 1)[frame]
    d.line((needle, 9, needle, 12), fill=rgb("#c23b2a"))
    for x in (15, 19):
        d.rectangle((x, 14, x + 1, 15), fill=rgb("#f1e6cc"))
        d.point((x + 1, 15), fill=rgb("#a88a5c"))
    return im


def tape(frame):
    """O toca-fitas: a alça, os dois alto-falantes, que pulsam, e a fita, que gira."""
    im, d = blank()
    for line in ((5, 1, 20, 1), (4, 2, 4, 5), (21, 2, 21, 5)):
        d.line(line, fill=rgb("#8f96a3"))
    d.rectangle((1, 6, 24, 18), fill=rgb("#59616f"))
    d.rectangle((1, 6, 24, 7), fill=rgb("#8a93a2"))
    d.line((1, 18, 24, 18), fill=rgb("#3d4350"))
    outline(d, (0, 5, 25, 19), "#1b1d26")
    loud = frame % 2 == 1
    for x in (2, 17):
        d.rectangle((x + 1, 9, x + 5, 17), fill=rgb("#1b1d26"))
        d.rectangle((x, 10, x + 6, 16), fill=rgb("#1b1d26"))
        d.rectangle((x + 2, 12, x + 4, 14), fill=rgb("#4c8fd0" if loud else "#3b6fa6"))
        d.point((x + 3, 13), fill=rgb("#d5e6f5"))
        if loud:
            d.point([(x + 1, 11), (x + 5, 11), (x + 1, 15), (x + 5, 15)], fill=rgb("#5a606e"))
    d.rectangle((10, 9, 15, 13), fill=rgb("#efe6cf"))
    d.rectangle((10, 11, 15, 12), fill=rgb("#2a2c36"))
    for x in (10, 14):
        d.point((x + (0, 1, 1, 0)[frame], (11, 11, 12, 12)[frame]), fill=rgb("#ffffff"))
    for i, color in enumerate(("#e2513c", "#e9ebf0", "#e9ebf0")):
        d.rectangle((10 + i * 2, 15, 10 + i * 2, 16), fill=rgb(color))
    return im


# A altura das quatro barras de luz da caixa de som em cada quadro.
SPEAKER_BARS = ((2, 5, 3, 4), (4, 3, 5, 2), (5, 2, 4, 3), (3, 4, 2, 5))


def speaker(frame):
    """A caixa de som em pé, com as barras de luz na frente."""
    im, d = blank()
    d.rectangle((7, 2, 18, 18), fill=rgb("#343a48"))
    d.line((8, 5, 8, 17), fill=rgb("#4a5264"))
    d.line((17, 5, 17, 17), fill=rgb("#272c38"))
    for y in range(6, 18, 2):
        for x in range(9 + y // 2 % 2, 17, 2):
            d.point((x, y), fill=rgb("#262b36"))
    d.rectangle((8, 2, 17, 4), fill=rgb("#555e72"))
    d.line((9, 3, 16, 3), fill=rgb("#7ad1f7"))
    outline(d, (6, 1, 19, 19), "#14161d")
    for i, height in enumerate(SPEAKER_BARS[frame]):
        x = 9 + i * 2 + i // 2
        d.line((x, 15, x, 16 - height), fill=rgb("#7ad1f7"))
    return im


DEVICES = {"vinyl": vinyl, "radio": radio, "tape": tape, "speaker": speaker}


def build_devices(props):
    """Cada aparelho em cada mesa; `props` traz as mesas."""
    built = {}
    for table, (sprite, up) in TABLES.items():
        base = props[sprite][0]
        for device, draw in DEVICES.items():
            for frame in range(FRAMES):
                image = Image.new("RGBA", (base.width, H + up))
                image.alpha_composite(base, (0, image.height - base.height))
                image.alpha_composite(draw(frame), ((base.width - W) // 2, 0))
                built[f"music-{device}-{table}" + (f"-{frame}" if frame else "")] = (image, SOLID)
    return built

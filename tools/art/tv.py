"""As imagens da TV da sala de reunião enquanto há uma reunião (#150): desenho próprio, por cima da TV apagada do LPC. A peça `tv` é a
TV apagada, e cada imagem é `tv-1`, `tv-2`... Nenhuma tem texto, marca ou símbolo."""
from PIL import ImageDraw

from looks import rgb

# A tela dentro da moldura, e a luz que passa de vermelha a verde.
LEFT, TOP, WIDTH, HEIGHT = 2, 3, 64, 36
LIGHT = (33, 41, 34, 41)

PAPER, INK, SOFT = "#f3efe4", "#3c4152", "#c9c4b6"
BLUE, GREEN, YELLOW, RED, PURPLE = "#3e7abe", "#4fae6a", "#f2c14e", "#e0664f", "#8b6bc2"


def bars(d):
    """Um gráfico de barras que cresce."""
    d.rectangle((0, 0, 63, 35), fill=rgb(PAPER))
    d.rectangle((5, 4, 27, 5), fill=rgb(INK))
    for y in (12, 18, 24):
        d.line((5, y, 58, y), fill=rgb("#dfdacb"))
    for i, (height, color) in enumerate(((6, BLUE), (10, BLUE), (8, BLUE), (14, BLUE), (17, BLUE), (21, GREEN))):
        x = 7 + i * 9
        d.rectangle((x, 30 - height, x + 5, 30), fill=rgb(color))
        d.line((x, 30 - height, x + 5, 30 - height), fill=rgb("#7fb0e6" if color == BLUE else "#8fd6a2"))
    d.line((5, 31, 60, 31), fill=rgb(INK))


def lines(d):
    """Duas linhas num fundo escuro."""
    d.rectangle((0, 0, 63, 35), fill=rgb("#1b2740"))
    for y in (8, 15, 22, 29):
        d.line((4, y, 59, y), fill=rgb("#2b3a5a"))
    d.line([(5, 21), (14, 24), (23, 18), (32, 22), (41, 19), (50, 23), (58, 20)], fill=rgb(YELLOW))
    rise = [(5, 28), (14, 25), (23, 27), (32, 17), (41, 14), (50, 9), (58, 5)]
    d.line(rise, fill=rgb("#6fe09a"), width=2)
    for x, y in rise:
        d.rectangle((x - 1, y - 1, x + 1, y + 1), fill=rgb("#d8ffe6"))
    d.line((4, 32, 59, 32), fill=rgb("#8390ad"))


def slide(d):
    """Um slide: o título, os tópicos e uma figura."""
    d.rectangle((0, 0, 63, 35), fill=rgb(PAPER))
    d.rectangle((0, 0, 63, 8), fill=rgb(PURPLE))
    d.rectangle((5, 3, 34, 5), fill=rgb("#ffffff"))
    for i, width in enumerate((22, 17, 20, 13)):
        y = 13 + i * 5
        d.rectangle((5, y, 6, y + 1), fill=rgb(RED))
        d.rectangle((9, y, 9 + width, y + 1), fill=rgb(INK))
    d.rectangle((38, 13, 58, 30), fill=rgb("#bfe3f2"))
    d.ellipse((50, 15, 54, 19), fill=rgb(YELLOW))
    d.polygon([(38, 30), (45, 19), (52, 30)], fill=rgb(GREEN))
    d.polygon([(47, 30), (53, 23), (58, 29), (58, 30)], fill=rgb("#3a8a53"))
    d.rectangle((38, 13, 58, 30), outline=rgb(INK))


def sheet(d):
    """Uma planilha, com uma célula escolhida."""
    d.rectangle((0, 0, 63, 35), fill=rgb("#ffffff"))
    d.rectangle((0, 0, 63, 6), fill=rgb("#2f8f57"))
    for x in (6, 24, 39, 52):
        d.rectangle((x, 3, x + 6, 3), fill=rgb("#dff5e7"))
    for row in range(5):
        y = 7 + row * 6
        if row % 2:
            d.rectangle((0, y, 63, y + 5), fill=rgb("#eef6f0"))
        d.line((0, y + 5, 63, y + 5), fill=rgb("#c8d3cc"))
        for x, width in ((3, (11, 9, 12, 8, 10)[row]), (23, (7, 5, 8, 6, 7)[row]), (38, (6, 8, 5, 7, 6)[row]), (52, (5, 7, 6, 8, 5)[row])):
            d.rectangle((x, y + 2, x + width, y + 2), fill=rgb(INK if x == 3 else "#7a8295"))
    for x in (20, 35, 49):
        d.line((x, 0, x, 35), fill=rgb("#c8d3cc"))
    d.rectangle((35, 18, 49, 24), outline=rgb(BLUE))


def pie(d):
    """Uma pizza, com a legenda."""
    d.rectangle((0, 0, 63, 35), fill=rgb("#243044"))
    box = (5, 4, 33, 32)
    for start, end, color in ((-90, 70, BLUE), (70, 170, YELLOW), (170, 230, RED), (230, 270, GREEN)):
        d.pieslice(box, start, end, fill=rgb(color))
    d.ellipse((13, 12, 25, 24), fill=rgb("#243044"))
    for i, (color, width) in enumerate(((BLUE, 14), (YELLOW, 10), (RED, 12), (GREEN, 7))):
        y = 8 + i * 6
        d.rectangle((39, y, 41, y + 2), fill=rgb(color))
        d.rectangle((44, y + 1, 44 + width, y + 1), fill=rgb("#d9e0ec"))


def schedule(d):
    """Um cronograma, com a linha de hoje."""
    d.rectangle((0, 0, 63, 35), fill=rgb(PAPER))
    d.rectangle((0, 0, 63, 5), fill=rgb("#4a5168"))
    for x in range(18, 64, 9):
        d.line((x, 6, x, 35), fill=rgb("#e0dbcc"))
        d.rectangle((x + 3, 2, x + 5, 3), fill=rgb("#c3c9d9"))
    for i, (x, width, color) in enumerate(((19, 14, BLUE), (25, 19, GREEN), (36, 12, YELLOW), (41, 20, PURPLE), (52, 9, RED))):
        y = 9 + i * 5
        d.rectangle((3, y + 1, 3 + (10, 7, 11, 8, 9)[i], y + 1), fill=rgb(INK))
        d.rectangle((x, y, x + width, y + 2), fill=rgb(color))
    d.line((44, 6, 44, 35), fill=rgb(RED))


def flow(d):
    """Um esquema: três caixas ligadas por setas."""
    d.rectangle((0, 0, 63, 35), fill=rgb("#fbfaf5"))
    for x, y, color in ((4, 5, BLUE), (41, 5, GREEN), (23, 22, YELLOW)):
        d.rectangle((x, y, x + 18, y + 9), fill=rgb(color), outline=rgb(INK))
        d.rectangle((x + 4, y + 4, x + 14, y + 5), fill=rgb("#ffffff" if color != YELLOW else INK))
    d.line((24, 9, 39, 9), fill=rgb(INK))
    d.line([(37, 7), (39, 9), (37, 11)], fill=rgb(INK))
    d.line([(50, 16), (50, 27), (43, 27)], fill=rgb(INK))
    d.line([(45, 25), (43, 27), (45, 29)], fill=rgb(INK))
    d.line([(21, 27), (13, 27), (13, 17)], fill=rgb(INK))
    d.line([(11, 19), (13, 17), (15, 19)], fill=rgb(INK))


PICTURES = (bars, lines, slide, sheet, pie, schedule, flow)


def build_tv(props):
    """A TV ligada em cada imagem; `props` traz a apagada."""
    off = props["tv"][0]
    built = {}
    for number, draw in enumerate(PICTURES, 1):
        image = off.copy()
        screen = off.crop((LEFT, TOP, LEFT + WIDTH, TOP + HEIGHT))
        draw(ImageDraw.Draw(screen))
        image.paste(screen, (LEFT, TOP))
        ImageDraw.Draw(image).rectangle(LIGHT, fill=rgb("#6fe09a"))
        built[f"tv-{number}"] = (image, None)
    return built

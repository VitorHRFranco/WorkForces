#!/usr/bin/env python3
"""Gera a arte do escritório a partir do LPC Revised (OGA-BY 3.0; créditos em assets/CREDITS.md).

Uso, na raiz do repositório (precisa de Python 3.10+ e Pillow):
    python tools/art/build_art.py          # refaz as imagens, as peças do personagem, os móveis, o catálogo e as prévias
    python tools/art/build_art.py --map    # também reescreve os mapas de assets/map/ (perde edições feitas no Tiled)
    python tools/art/build_art.py --check  # confere que a arte do repositório sai daí (sai com 1 se não)

Os arquivos do LPC vêm de assets/lpc/ e assets/ulpc/, copiados por tools/art/vendor_lpc.py e vendor_ulpc.py (dos commits em
catalog.py). O gerador não acessa a rede. As peças do personagem que não vêm prontas do LPC Revised estão em people_pieces.py. Os visuais de escritório estão em looks.py, e as plantas, em plans.py.
"""
import argparse
import json
import math
import os
import sys
import tempfile

from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import catalog  # noqa: E402
import desk_things  # noqa: E402
import devices  # noqa: E402
import furniture  # noqa: E402
import looks  # noqa: E402
import people_pieces  # noqa: E402
import plans  # noqa: E402
import sides  # noqa: E402
import tv  # noqa: E402
from source import LPC_DIR, REPO, T, lpc, trim  # noqa: E402

WALL_FILL = (58, 52, 70, 255)  # #3a3446, por baixo das bordas do topo da parede

# ---------------------------------------------------------------- tileset (assets/map/office.png)

BORDER = {  # peças do "Plain Smooth Border" sobre o preenchimento do topo da parede
    "top-v-top": (0, 0, 32, 32),
    "top-v-mid": (0, 32, 32, 64),
    "top-v-bot": (0, 64, 32, 96),
    "top-h-left": (32, 96, 64, 128),
    "top-h-mid": (64, 96, 96, 128),
    "top-h-right": (96, 96, 128, 128),
    "top-single": (0, 96, 32, 128),
}
TILE_NAMES = (
    ["wood-0", "wood-1", "wood-2", "carpet", "tile"]
    + [f"face-top-{i}" for i in range(3)]
    + [f"face-bottom-{i}" for i in range(3)]
    + list(BORDER)
    # Só das plantas novas (#126): outras madeiras e outros carpetes, os pisos que a pessoa escolhe, e as paredes dos visuais de
    # escritório. Um bloco novo entra sempre no fim, para os números dos outros não mudarem nos mapas que já existem.
    + [f"wood-{tone}-{i}" for tone in ("light", "warm") for i in range(3)]
    + ["tile-warm", "rug-blue", "rug-purple", "rug-gray", "rug-red", "rug-navy"]
    + [f"rug-dark-{i}" for i in range(4)]
    + [f"floor-{name}-{i}" for name in ("carpet-gray", "carpet-blue", "concrete", "porcelain", "wood") for i in range(looks.FLOOR_COLS * looks.FLOOR_ROWS)]
    + [f"{look}-{side}-face-{part}-{i}" for look in looks.LOOKS for side in ("outer", "inner") for part in ("top", "bottom") for i in range(3)]
    + [f"{look}-{name}" for look in looks.LOOKS for name in BORDER]
)
TILE_COLUMNS = 8


def build_tileset():
    tiles = {}
    wood, carpet, tile = (lpc(f"Structure/Floor/{name}.png") for name in ("Wood Floor A", "Geometric Carpet C", "Tile A"))
    for name, x in (("wood", 96), ("wood-light", 128), ("wood-warm", 64)):
        for i in range(3):
            tiles[f"{name}-{i}"] = wood.crop((x, 32 * i, x + 32, 32 * i + 32))
    for name, x, y in (("carpet", 160, 0), ("rug-blue", 128, 32), ("rug-purple", 96, 32), ("rug-gray", 32, 32), ("rug-red", 224, 32), ("rug-navy", 128, 64)):
        tiles[name] = carpet.crop((x, y, x + 32, y + 32))
    tiles["tile"], tiles["tile-warm"] = tile.crop((32, 0, 64, 32)), tile.crop((0, 0, 32, 32))
    tiles |= {f"rug-dark-{i}": image for i, image in enumerate(looks.carpet_tiles("#5d6472", 4))}
    tiles |= {f"floor-{name}-{i}": image for name, blocks in looks.build_floors().items() for i, image in enumerate(blocks)}
    grain = lpc("Structure/Walls/Grainy Plain Wall.png")
    face = Image.new("RGBA", (96, 64))
    face.alpha_composite(grain.crop((0, 0, 96, 32)), (0, 0))
    face.alpha_composite(grain.crop((0, 64, 96, 96)), (0, 32))
    face.alpha_composite(lpc("Structure/Walls/Half-Wall Paneling A.png").crop((96, 32, 192, 64)), (0, 32))
    for i in range(3):
        tiles[f"face-top-{i}"] = face.crop((32 * i, 0, 32 * i + 32, 32))
        tiles[f"face-bottom-{i}"] = face.crop((32 * i, 32, 32 * i + 32, 64))
    border = lpc("Structure/Wall Borders/Plain Smooth Border.png")
    for name, box in BORDER.items():
        tile = Image.new("RGBA", (T, T), WALL_FILL)
        tile.alpha_composite(border.crop(box))
        tiles[name] = tile
    for look, style in looks.LOOKS.items():
        for side, face in (("outer", looks.outer_wall(look)), ("inner", looks.glass_wall(style["metal"]))):
            for i in range(3):
                tiles[f"{look}-{side}-face-top-{i}"] = face.crop((32 * i, 0, 32 * i + 32, 32))
                tiles[f"{look}-{side}-face-bottom-{i}"] = face.crop((32 * i, 32, 32 * i + 32, 64))
        dx, dy = style["border"]
        for name, (x0, y0, x1, y1) in BORDER.items():
            tile = Image.new("RGBA", (T, T), style["fill"])
            tile.alpha_composite(border.crop((x0 + dx, y0 + dy, x1 + dx, y1 + dy)))
            tiles[f"{look}-{name}"] = tile
    rows = (len(TILE_NAMES) + TILE_COLUMNS - 1) // TILE_COLUMNS
    sheet = Image.new("RGBA", (TILE_COLUMNS * T, rows * T))
    for index, name in enumerate(TILE_NAMES):
        sheet.alpha_composite(tiles[name], ((index % TILE_COLUMNS) * T, (index // TILE_COLUMNS) * T))
    return sheet


def tile_of(tileset, gid):
    """O bloco de um número do mapa (que começa em 1)."""
    x, y = (gid - 1) % TILE_COLUMNS * T, (gid - 1) // TILE_COLUMNS * T
    return tileset.crop((x, y, x + T, y + T))


# ---------------------------------------------------------------- móveis (sprites/props.png + props.ts do protocolo)
# Cada prop: imagem recortada e "solid" = [esquerda, topo, largura, altura] relativo à âncora
# (centro da base da imagem), ou None quando não bloqueia a passagem.


def composite(size, parts):
    canvas = Image.new("RGBA", size)
    for image, at in parts:
        canvas.alpha_composite(image, at)
    return trim(canvas)


def whiteboard():
    """O quadro branco da sala de reunião (#119), desenho próprio: moldura de metal, bandeja com canetas, dois post-its e riscos."""
    line, metal, light, dark = (52, 56, 66, 255), (150, 158, 166, 255), (196, 203, 208, 255), (108, 115, 124, 255)
    ink, blue, red = (58, 62, 74, 255), (62, 122, 190, 255), (200, 74, 68, 255)
    board = Image.new("RGBA", (64, 42))
    draw = ImageDraw.Draw(board)
    draw.rectangle((0, 0, 63, 37), fill=metal, outline=line)
    draw.line((1, 1, 62, 1), fill=light)
    draw.line((1, 1, 1, 36), fill=light)
    draw.rectangle((3, 3, 60, 34), fill=(243, 243, 236, 255), outline=dark)
    draw.line((4, 4, 59, 4), fill=(214, 217, 214, 255))  # a sombra da moldura
    for x, y, paper, glue in ((8, 9, (250, 218, 84, 255), (222, 186, 58, 255)), (45, 15, (244, 146, 190, 255), (216, 114, 160, 255))):
        draw.rectangle((x, y, x + 9, y + 9), fill=paper)
        draw.line((x, y, x + 9, y), fill=glue)
        draw.line((x + 2, y + 3, x + 7, y + 3), fill=ink)
        draw.line((x + 2, y + 5, x + 5, y + 5), fill=ink)
        draw.line((x + 1, y + 10, x + 10, y + 10), fill=(206, 208, 204, 255))
    # A seta de um post-it ao outro e o título sublinhado.
    draw.line([(21, 15), (26, 12), (32, 12), (38, 16), (41, 19)], fill=blue)
    draw.line([(37, 20), (41, 20), (41, 16)], fill=blue)
    draw.line((27, 7, 38, 7), fill=ink)
    draw.line([(10, 27), (13, 30), (19, 24)], fill=red)
    draw.line((23, 26, 36, 26), fill=ink)
    draw.line((23, 29, 32, 29), fill=ink)
    draw.rectangle((12, 37, 51, 40), fill=metal, outline=line)
    draw.line((13, 38, 50, 38), fill=light)
    for x, color in ((18, red), (25, blue), (40, ink)):
        draw.line((x, 36, x + 4, 36), fill=color)
    return trim(board)


def build_props():
    desk = lpc(looks.FURNITURE + "Desk, Office.png")
    laptop = lpc("Objects/Small Items/Laptop.png")
    chair = lpc(looks.FURNITURE + "Seating/Chair, Office.png")
    planter = lpc(looks.FURNITURE + "Planter.png")
    card = lpc(looks.FURNITURE + "Table, Card.png")
    paint = lpc("Objects/Wall Items/Paintings, Abstract.png")
    posters = lpc("Objects/Wall Items/Posters.png")
    table_left, table_mid, table_right = (card.crop((x, 128, x + 32, 189)) for x in (0, 32, 64))
    # Estilos da mesa (DeskStyle do protocolo): a cor da mesa e a do notebook. O que vai em cima dela vem de desk_things.py.
    desk_colors = {"black": (0, 64, 64, 128), "white": (64, 64, 128, 128), "wood": (128, 64, 192, 128), "gray": (0, 128, 64, 192)}
    laptop_colors = {"dark": (32, 0, 64, 32), "light": (96, 0, 128, 32)}
    plants = {"bromeliad": (96, 0, 128, 32), "flowers": (128, 0, 160, 32)}

    def styled_desk(color, laptop_color):
        return composite((64, 64), [(desk.crop(desk_colors[color]), (0, 0)), (laptop.crop(laptop_colors[laptop_color]), (16, 2))])

    props = {
        "desk-wood": (styled_desk("wood", "dark"), [-29, -21, 58, 21]),  # as duas do mapa
        "desk-white": (styled_desk("white", "light"), [-29, -21, 58, 21]),
        "chair-back": (trim(chair.crop((0, 0, 32, 34))), None),  # vista de costas: quem senta olha para cima
        "chair-front": (trim(chair.crop((0, 40, 32, 82))), None),  # vista de frente, com o assento à mostra
        "plant-tree": (trim(planter.crop((64, 0, 96, 84))), [-10, -12, 20, 12]),
        "plant-fern": (trim(planter.crop((128, 34, 160, 84))), [-10, -10, 20, 10]),
        "bookcase": (trim(lpc(looks.FURNITURE + "Cabinet.png").crop((64, 96, 128, 172))), [-32, -16, 64, 16]),
        "sofa": (trim(lpc(looks.FURNITURE + "Seating/Sofa, Casual A.png").crop((320, 0, 416, 64))), [-46, -20, 92, 20]),
        "armchair-back": (trim(lpc(looks.FURNITURE + "Seating/Chair, Sofa A.png").crop((96, 96, 128, 128))), [-12, -8, 24, 8]),
        "coffee-table": (trim(lpc(looks.FURNITURE + "Table, Ornate Wood.png").crop((8, 35, 56, 60))), [-22, -12, 44, 12]),
        "floor-lamp": (trim(lpc(looks.FURNITURE + "Lighting, Floor.png").crop((0, 0, 32, 54))), [-6, -6, 12, 6]),
        "water-cooler": (trim(lpc(looks.FURNITURE + "Water Cooler.png").crop((0, 0, 32, 64))), [-10, -10, 20, 10]),
        "copier": (trim(lpc(looks.FURNITURE + "Copy Machine.png").crop((0, 0, 64, 64))), [-28, -18, 56, 18]),
        "vending": (looks.stocked(trim(lpc(looks.FURNITURE + "Vending Machine.png").crop((16, 0, 48, 64)))), [-16, -20, 32, 20]),
        "tv": (trim(lpc(looks.FURNITURE + "TV, Widescreen.png").crop((230, 0, 316, 64))), None),
        "whiteboard": (whiteboard(), None),
        "painting-a": (trim(paint.crop((35, 3, 94, 46))), None),
        "painting-b": (trim(paint.crop((141, 1, 180, 32))), None),
        "poster-a": (trim(posters.crop((3, 39, 27, 75))), None),
        "poster-b": (trim(posters.crop((67, 35, 94, 75))), None),
        "meeting-table": (composite((160, 61), [(piece, (32 * i, 0)) for i, piece in enumerate([table_left, table_mid, table_mid, table_mid, table_right])]), [-80, -23, 160, 23]),
    }
    for color in desk_colors:
        for laptop_color in laptop_colors:
            props[f"desk-{color}-{laptop_color}"] = (styled_desk(color, laptop_color), [-29, -21, 58, 21])
    for name, box in plants.items():
        # As "Flores" do Decorar: a peça do LPC é só o alto, e vai por cima do vaso vazio, que fica 32 px abaixo na mesma folha.
        props[f"deco-{name}"] = (composite((32, 56), [(planter.crop((96, 32, 128, 88)), (0, 0)), (planter.crop(box), (0, 0))]), [-10, -10, 20, 10])
    props |= looks.build_office_props() | furniture.build_furniture()
    props |= devices.build_devices(props) | tv.build_tv(props) | desk_things.build_desk_things()
    return props | sides.build_sides(props, furniture.WOODS)


# ---------------------------------------------------------------- portas (sprites/doors.png)
# Desenho próprio, com as cores das bordas da parede. As portas ficam só em paredes horizontais, vistas de frente: numa parede
# vertical, vista de cima, uma porta não tem como parecer uma. As duas folhas giram para longe de quem olha ou para perto, como
# as portas do LPC, e o cliente escolhe o lado pelo de quem chega.

DOOR_FRAME = (128, 128)
DOOR_MARGIN = 32  # o que sobra de cada lado do vão, para as folhas que abrem em leque
# O giro de cada quadro, para cima (longe de quem olha) e para baixo (perto). Para baixo há espaço, e as folhas passam dos 90 graus.
DOOR_ANGLES = {-1: (0, 28, 54, 74), 1: (0, 38, 78, 128)}


def front_leaf(colors):
    """A folha da esquerda vista de frente; a da direita é o espelho."""
    line, light, fill, metal = colors
    leaf = Image.new("RGBA", (27, 57), line)
    draw = ImageDraw.Draw(leaf)
    draw.rectangle((1, 1, 25, 55), fill=light)
    draw.rectangle((2, 2, 25, 55), fill=fill)
    for top, bottom in ((5, 24), (29, 51)):
        draw.rectangle((5, top, 21, bottom), fill=line)
        draw.rectangle((6, top + 1, 21, bottom), fill=light)
        draw.rectangle((6, top + 1, 20, bottom - 1), fill=fill)
    draw.rectangle((23, 24, 24, 32), fill=line)
    draw.line((23, 25, 23, 31), fill=metal)
    return leaf


def turned_leaf(leaf, angle, way):
    """A folha girando, com a dobradiça no x = largura da folha: longe da dobradiça ela fica mais alta no quadro se vai para longe (-1)
    ou mais baixa se vem (1), e além dos 90 graus passa para o outro lado da dobradiça."""
    width, height = leaf.size
    reach = width * math.cos(math.radians(angle))
    depth = width * math.sin(math.radians(angle))
    shown = max(2, round(abs(reach)))
    image = Image.new("RGBA", (2 * width, height + round(depth)))
    for x in range(shown):
        source = leaf.crop((x * width // shown, 0, x * width // shown + 1, height))
        image.paste(source, (width + x if reach > 0 else width - 1 - x, way * round(depth * x / (shown - 1))))
    return image


def front_door(leaf, jamb, angle, way):
    """O vão de uma parede horizontal: na face dela, o batente com as folhas. O topo da parede é outro quadro (`build_doors`)."""
    face, light, dark = jamb
    image = Image.new("RGBA", (64, DOOR_FRAME[1]))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 32, 63, 95), fill=face)
    draw.line((0, 32, 63, 32), fill="#4b4b60")
    draw.rectangle((0, 33, 63, 34), fill=light)
    for x, edge, top in ((0, dark, 33), (1, light, 35), (62, light, 35), (63, dark, 33)):
        draw.line((x, top, x, 95), fill=edge)
    draw.rectangle((4, 38, 59, 95), fill="#3a3446")
    draw.rectangle((5, 39, 58, 95), fill=(0, 0, 0, 0))
    if angle:
        draw.rectangle((5, 39, 58, 41), fill="#2a2433")  # a sombra do batente, no alto do vão
    frame = Image.new("RGBA", DOOR_FRAME)
    frame.paste(image, (DOOR_MARGIN, 0))
    leaves = Image.new("RGBA", DOOR_FRAME)
    leaf = turned_leaf(leaf, angle, way)
    leaves.alpha_composite(leaf, (DOOR_MARGIN + 5 - 27, 39))
    leaves.alpha_composite(leaves.transpose(Image.FLIP_LEFT_RIGHT))
    if way < 0:
        leaves.paste((0, 0, 0, 0), (0, 0, DOOR_FRAME[0], 42 if angle else 39))  # as que vão para longe somem atrás do batente
    frame.alpha_composite(leaves)
    return frame


def door_styles():
    """As portas de cada tipo (DOOR_STYLES do protocolo): a folha, a folha vermelha da sala fechada, o batente (cor, luz, sombra) e o
    bloco do topo da parede."""
    styles = {
        "wood": (
            front_leaf(("#4a2a20", "#9a5b3a", "#74402b", "#e8c170")),  # contorno, luz, folha, puxador
            front_leaf(("#3a1210", "#a8392a", "#7a1f17", "#e8c170")),
            ("#c4b59f", "#e3e7d3", "#6f6464"),
            "top-h-mid",
        ),
    }
    closed = looks.glass_leaf(("#8e2f28", "#e39a90", "#e8b3ac"))  # metal, luz, vidro
    for look, shine in (("corporate", "#c9d0d4"), ("studio", "#7b7f8e")):
        style = looks.LOOKS[look]
        metal = looks.rgb(style["metal"])
        styles[style["door"]] = (looks.glass_leaf((style["metal"], shine, "#bfe0e8")), closed, (metal, looks.shade(metal, 60), looks.shade(metal, -30)), f"{look}-top-h-mid")
    return styles


def build_doors(tileset):
    """sprites/doors.png: três linhas por tipo de porta. As duas primeiras são a porta e a vermelha, da sala fechada, com os passos de
    cada lado para onde ela abre. Na terceira, o topo da parede que passa por cima do vão: separado, porque fica translúcido com
    alguém embaixo dele."""
    width, height = DOOR_FRAME
    styles = door_styles()
    sheet = Image.new("RGBA", (sum(map(len, DOOR_ANGLES.values())) * width, 3 * len(styles) * height))
    for index, (leaf, closed, jamb, top) in enumerate(styles.values()):
        for row, shown in enumerate((leaf, closed)):
            frames = [front_door(shown, jamb, angle, way) for way, angles in DOOR_ANGLES.items() for angle in angles]
            for column, frame in enumerate(frames):
                sheet.paste(frame, (column * width, (3 * index + row) * height))
        # Passa 1 px de cada lado do vão (as colunas são iguais): sem isso, num zoom quebrado, o chão aparece num risco entre ele e a parede.
        for left in (-1, T - 1, T + 1):
            sheet.paste(tile_of(tileset, TILE_NAMES.index(top) + 1), (DOOR_MARGIN + left, (3 * index + 2) * height))
    return sheet


def pack(images, width=512, pad=2):
    """Empacota em prateleiras (mais altos primeiro). Devolve (atlas, {nome: (x, y, w, h)})."""
    x = y = shelf = 0
    places = {}
    for name, image in sorted(images.items(), key=lambda item: (-item[1].size[1], item[0])):
        w, h = image.size
        if x + w > width:
            x, y, shelf = 0, y + shelf + pad, 0
        places[name] = (x, y, w, h)
        x += w + pad
        shelf = max(shelf, h)
    atlas = Image.new("RGBA", (width, y + shelf))
    for name, (px, py, _, _) in places.items():
        atlas.alpha_composite(images[name], (px, py))
    return atlas, places


# ---------------------------------------------------------------- pessoas (sprites/parts/ e o catálogo do personagem)
# Cada peça vira uma faixa de 768x256 na cor de referência da família (catalog.FAMILIES): 12 colunas x 4 linhas de 64 px.
# Colunas: 0-7 andando, 8-10 parado, 11 sentado (coluna 2 do Sitting.png do LPC: sentado numa cadeira).
# Linhas: 0 cima, 1 esquerda, 2 baixo, 3 direita. O cliente recolore e empilha as peças de cada aparência.

# Versão do catálogo: muda quando uma aparência guardada pode deixar de valer. Vai no catálogo e no `v` das aparências.
CATALOG_VERSION = 1

# Os 12 personagens de hoje, na ordem das contas (o id 1 é o primeiro). Viram as aparências LEGACY do catálogo.
PEOPLE = [  # (corpo, pele, cabelo, cor do cabelo, camisa, cor, calça, cor)
    ("m", "Peach", "Short 02 - Parted", "Brown", "Shirt 09 - Polo", "Cornflower", "Pants 03 - Pants", "Denim"),
    ("f", "Bronze", "Medium 07 - Bob, Side Part", "Black", "Shirt 07 - Buttoned Longsleeve Shirt", "Coral", "Pants 03 - Pants", "Charcoal"),
    ("m", "Coffee", "Short 05 - Natural", "Black", "Shirt 04 - T-shirt", "Emerald", "Pants 03 - Pants", "Charcoal"),
    ("f", "Peach", "Medium 03 - Idol", "Blonde", "Shirt 04 - T-shirt", "Lavender", "Pants 03 - Pants", "Denim"),
    ("m", "Tan", "Short 04 - Cowlick", "Chestnut", "Shirt 08 - Buttoned T-shirt", "Amber", "Pants 04 - Cuffed Pants", "Charcoal"),
    ("f", "Honey", "Medium 02 - Curly", "Raven", "Shirt 05 - V-neck T-shirt", "Cerulean", "Pants 02 - Leggings", "Black"),
    ("m", "Ivory", "Short 07 - Flat Top", "Black", "Shirt 01 - Longsleeve Shirt", "Charcoal", "Pants 03 - Pants", "Beige"),
    ("f", "Brown", "Medium 09 - Twists", "Black", "Shirt 06 - Scoop T-shirt", "Cerise", "Pants 03 - Pants", "Denim"),
    ("m", "Porcelain", "Short 03 - Curly", "Orange", "Shirt 09 - Polo", "Apple", "Pants 03 - Pants", "Charcoal"),
    ("f", "Tawny", "Medium 04 - Bangs & Bun", "Brown", "Shirt 02 - V-neck Longsleeve Shirt", "Azure", "Pants 04 - Cuffed Pants", "Charcoal"),
    ("m", "Brown", "Medium 06 - Dreadlocks", "Black", "Shirt 04 - T-shirt", "Amber", "Pants 03 - Pants", "Denim"),
    ("f", "Porcelain", "Medium 08 - Bob, Bangs", "Pink", "Shirt 09 - Polo", "Aegean", "Pants 03 - Pants", "Black"),
]

# Ordem das camadas, de baixo para cima. Cada nome é um campo da aparência; "hair-behind" é a camada de trás do cabelo.
LAYER_ORDER = ["hair-behind", "body", "feet", "legs", "top", "suspenders", "cardigan", "bowtie", "head", "eyes", "brows", "beard", "glasses", "hair", "hat"]

# Os ids de cada campo da aparência, na ordem do catálogo: as peças do LPC Revised pelo começo do id, e depois as de EXTRA_PIECES.
CATEGORIES = {
    "HAIR_STYLES": ("medium-", "short-"),
    "BEARDS": ("facial-",),
    "BROWS": ("brows-",),
    "TOPS": ("shirt-",),
    "LEGS": ("pants-", "shorts-"),
    "FEET": ("shoes", "boots", "socks-"),
    "GLASSES": ("glasses-",),
    "HATS": (),
}


def band(files):
    """As poses de uma peça (Walk, Idle e Sitting do LPC) numa faixa de 768x256."""
    walk, idle, sitting = (lpc(path) for path in files)
    sheet = Image.new("RGBA", (12 * 64, 256))
    sheet.alpha_composite(walk, (0, 0))
    sheet.alpha_composite(idle, (8 * 64, 0))
    sheet.alpha_composite(sitting.crop((128, 0, 192, 256)), (11 * 64, 0))
    return sheet


def part_name(piece_id, body, layer):
    """Nome do arquivo em sprites/parts/: <id>.png, <corpo>-<id>.png, ou <id>-behind.png para a camada de trás."""
    name = piece_id + ("-behind" if layer else "")
    return f"{body}-{name}.png" if body else f"{name}.png"


def build_parts():
    parts = {
        part_name(piece["id"], body, layer): band(files)
        for piece in catalog.PIECES
        for (body, layer), files in catalog.piece_files(piece).items()
    }
    return {**parts, **people_pieces.build(parts, part_name)}


def piece_id(lpc_name):
    """O id do catálogo de uma peça pelo nome da pasta do LPC (por exemplo "Shirt 09 - Polo")."""
    return next(piece["id"] for piece in catalog.PIECES if piece["folder"].split("/")[-1] == lpc_name)


def legacy_appearances():
    """Os 12 de hoje como aparências, com as chaves na ordem da Appearance (packages/protocol/src/appearance.ts)."""
    return [
        {
            "v": CATALOG_VERSION,
            "body": "masculine" if kind == "m" else "feminine",
            "skin": skin,
            "eyes": "Blue",
            "hair": {"style": piece_id(hair), "color": hair_color},
            "brows": None,
            "beard": None,
            "top": {"style": piece_id(shirt), "color": shirt_color},
            "cardigan": None,
            "suspenders": None,
            "legs": {"style": piece_id(pants), "color": pants_color},
            "feet": {"style": "shoes", "color": "Black"},
            "glasses": None,
            "bowtie": None,
            "hat": None,
        }
        for kind, skin, hair, hair_color, shirt, shirt_color, pants, pants_color in PEOPLE
    ]


def parts_index(parts):
    """Para cada peça: a família, o arquivo (ou um por corpo), a camada de trás quando houver, e o que os chapéus precisam saber:
    `covers` (ele esconde o cabelo acima da aba) e `lift` (quanto a tiara sobe com este cabelo)."""
    index = {}
    pieces = [*catalog.PIECES, {"id": "eyes", "family": "eyes"}, *catalog.EXTRA_PIECES]
    for piece in pieces:
        name = piece["id"]
        entry = {"family": piece["family"]}
        if part_name(name, None, "") in parts:
            entry["file"] = part_name(name, None, "")
        else:
            entry["byBody"] = {body: part_name(name, body, "") for body in catalog.BODIES}
        if part_name(name, None, "_Behind") in parts:
            entry["behind"] = part_name(name, None, "_Behind")
        if "covers" in piece:
            entry["covers"] = piece["covers"]
        if name in hair_styles():
            lift = people_pieces.hair_lift(parts, part_name, name)
            if lift:
                entry["lift"] = lift
        index[name] = entry
    return index


def slot_ids(slot):
    """Os ids de um campo da aparência: os do LPC Revised na ordem de sempre, e os novos depois."""
    first = [piece["id"] for piece in catalog.PIECES if CATEGORIES[slot] and piece["id"].startswith(CATEGORIES[slot])]
    return first + [piece["id"] for piece in catalog.EXTRA_PIECES if piece["slot"] == slot]


def hair_styles():
    return slot_ids("HAIR_STYLES")


def ts(value, indent=0):
    """Um valor em TypeScript: listas de textos numa linha, objetos uma chave por linha."""
    pad = "  " * (indent + 1)
    if isinstance(value, dict):
        if not value:
            return "{}"
        items = [f"{pad}{json.dumps(key, ensure_ascii=False)}: {ts(item, indent + 1)}," for key, item in value.items()]
        return "{\n" + "\n".join(items) + "\n" + "  " * indent + "}"
    if isinstance(value, list) and any(isinstance(item, (dict, list)) for item in value):
        items = [f"{pad}{ts(item, indent + 1)}," for item in value]
        return "[\n" + "\n".join(items) + "\n" + "  " * indent + "]"
    if value is None:
        return "null"
    return json.dumps(value, ensure_ascii=False)


def build_catalog(parts):
    """O catálogo do personagem (packages/protocol/src/people-catalog.ts), lido pelo protocolo, pelo cliente e pelo servidor."""
    with open(os.path.join(LPC_DIR, "ramps.json"), encoding="utf-8") as source:
        ramps = json.load(source)
    ramps["eyes"] = {"reference": catalog.EYES["Blue"], "named": catalog.EYES}
    constants = {
        "BODIES": list(catalog.BODIES),
        "SKINS": catalog.SKINS,
        "HAIR_COLORS": catalog.HAIR_COLORS,
        "CLOTHING_COLORS": catalog.CLOTHING_COLORS,
        "METALS": catalog.METALS,
        "EYE_COLORS": list(catalog.EYES),
        **{slot: slot_ids(slot) for slot in CATEGORIES},
        "FESTIVE": catalog.FESTIVE,
        "SKIRTS": catalog.SKIRTS,
        "RAMPS": ramps,
        "PARTS": parts_index(parts),
        "LAYER_ORDER": LAYER_ORDER,
        "LEGACY": legacy_appearances(),
    }
    lines = [
        "// Gerado por tools/art/build_art.py a partir de assets/lpc e assets/ulpc. Não edite.",
        "",
        "/** Versão do catálogo: muda quando uma aparência guardada pode deixar de valer. */",
        f"export const CATALOG_VERSION = {CATALOG_VERSION};",
    ]
    for name, value in constants.items():
        lines += ["", f"export const {name} = {ts(value)} as const;"]
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- robô (sprites/robot.png), desenho próprio

ROBOT = [
    "...........kk...........",
    "..........kaak..........",
    "..........kaAk..........",
    "...........kk...........",
    "...........kk...........",
    "....kkkkkkkkkkkkkkkk....",
    "...kLLLLLLLLLLLLLLMDk...",
    "...kLLkkkkkkkkkkkLMDk...",
    "...kLkssssssssssskMDk...",
    "...kLksseessseesskMDk...",
    "...kLksseessseesskMDk...",
    "...kLkssssssssssskMDk...",
    "...kLksssshhhsssskMDk...",
    "...kLLkkkkkkkkkkkLMDk...",
    "...kMMMMMMMMMMMMMMMDk...",
    "....kkkkkkkkkkkkkkkk....",
    ".......kDDDDDDDDDk......",
    "....kkkLLLLLLLLLLLkkk...",
    "...kMMkLLLLaaaLLLLkMMk..",
    "...kMMkLLLLaAaLLLMkMMk..",
    "...kMMkLLLLLLLLLLMkMMk..",
    "...kDDkLLLLLLLLLMMkDDk..",
    "....kk.kMMMMMMMMMk.kk...",
    ".......kDDDDDDDDDk......",
    "......kkkk.....kkkk.....",
    "......kDDk.....kDDk.....",
    "......kkkk.....kkkk.....",
    "........................",
]
ROBOT_COLORS = {
    "k": "#2a2238", "L": "#e8eef2", "M": "#b3c2cf", "D": "#7b8ba3",
    "s": "#1c2a44", "e": "#7ae8ff", "h": "#7ae8ff", "a": "#f07a55", "A": "#b84a3a",
}

# As 8 paletas do robô personalizado (#75): `classic` é a de hoje; as outras mantêm a mesma leitura de sombra e tela.
ROBOT_PALETTES = {
    "classic": ROBOT_COLORS,
    "red": {
        "k": "#2a2238", "L": "#f59b9b", "M": "#df5656", "D": "#a63232",
        "s": "#2b1724", "e": "#ffe57a", "h": "#ffe57a", "a": "#7ae8ff", "A": "#3b9ec4",
    },
    "orange": {
        "k": "#2a2238", "L": "#ffc085", "M": "#eb8338", "D": "#b5561c",
        "s": "#2b1e17", "e": "#7ae8ff", "h": "#7ae8ff", "a": "#ffe066", "A": "#c79a24",
    },
    "yellow": {
        "k": "#2a2238", "L": "#fff099", "M": "#ebd04a", "D": "#b89624",
        "s": "#262317", "e": "#7ae8ff", "h": "#7ae8ff", "a": "#f07a55", "A": "#b84a3a",
    },
    "green": {
        "k": "#2a2238", "L": "#9be8b4", "M": "#4ebd74", "D": "#2c854c",
        "s": "#162b22", "e": "#c9ff8a", "h": "#c9ff8a", "a": "#f07a55", "A": "#b84a3a",
    },
    "teal": {
        "k": "#2a2238", "L": "#99ebe6", "M": "#3eb5b0", "D": "#227d7a",
        "s": "#152930", "e": "#a8f7ff", "h": "#a8f7ff", "a": "#f07a55", "A": "#b84a3a",
    },
    "purple": {
        "k": "#2a2238", "L": "#cdb3f5", "M": "#9668e0", "D": "#623ba8",
        "s": "#1e1730", "e": "#7ae8ff", "h": "#7ae8ff", "a": "#ff9ec7", "A": "#bf5484",
    },
    "pink": {
        "k": "#2a2238", "L": "#f7b5d4", "M": "#e673aa", "D": "#ad4076",
        "s": "#2b1726", "e": "#9cf0ff", "h": "#9cf0ff", "a": "#ffe066", "A": "#c79a24",
    },
}


def render_pixel_grid(rows, colors):
    """Desenha uma grade 24x28 ('.' = transparente) numa imagem RGBA."""
    assert len(rows) == 28 and all(len(row) == 24 for row in rows), "grade do robô precisa ser 24x28"
    image = Image.new("RGBA", (24, 28))
    for y, row in enumerate(rows):
        for x, char in enumerate(row):
            if char != ".":
                value = colors[char]
                image.putpixel((x, y), tuple(int(value[i:i + 2], 16) for i in (1, 3, 5)) + (255,))
    return image


def robot_frame(blink, palette=ROBOT_COLORS):
    colors = dict(palette)
    rows = list(ROBOT)
    if blink:  # olhos fechados e a luz da antena trocada
        colors["a"], colors["A"] = colors["A"], "#ffd27a"
        rows[9] = "...kLkssssssssssskMDk..."
        rows[10] = "...kLksseessseesskMDk..."
    return render_pixel_grid(rows, colors)


def build_robot(color="classic"):
    palette = ROBOT_PALETTES[color]
    sheet = Image.new("RGBA", (48, 28))
    sheet.alpha_composite(robot_frame(False, palette), (0, 0))
    sheet.alpha_composite(robot_frame(True, palette), (24, 0))
    return sheet


def _pad_rows(top, lines):
    """Alinha `lines` (24 colunas) numa grade 24x28 com linhas transparentes em cima e embaixo."""
    blank = "." * 24
    return [blank] * top + list(lines) + [blank] * (28 - top - len(lines))


# Os 7 acessórios do robô (#75): cada um vira uma folha 48x28 transparente alinhada aos dois quadros de `ROBOT`.
ROBOT_ACCESSORY_ART = {
    "hat": {
        "rows": _pad_rows(0, [
            "......kkkkkkkkkkkk......",
            ".....kHHHHHHHHHHHHk.....",
            ".....kHLLLLHHHHDDHk.....",
            ".....kBBBBBBBBBBBBk.....",
            "..kkkkBBBBBBBBBBBBkkkk..",
            ".kHHHHHHHHHHHHHHHHHHHHk.",
            "..kkkkkkkkkkkkkkkkkkkk..",
        ]),
        "colors": {"k": "#2a2238", "H": "#3b3e4f", "L": "#5d627a", "D": "#242633", "B": "#d94f4f"},
    },
    "antenna": {
        "rows": _pad_rows(0, [
            ".....kk..........kk.....",
            "....kggk........kggk....",
            ".....kk..........kk.....",
            ".....kMk........kMk.....",
            ".....kMk........kMk.....",
            ".....kMMk......kMMk.....",
        ]),
        "colors": {"k": "#2a2238", "M": "#b3c2cf", "g": "#7ae8ff"},
        "blink": {"g": "#ffd27a"},
    },
    "glasses": {
        "rows": _pad_rows(8, [
            "......FFFFF.FFFFF.......",
            "....FFFGggFFFGggFFFF....",
            "......FggGF.FggGF.......",
            "......FFFFF.FFFFF.......",
        ]),
        # Armação dourada: escura, ela sumia sobre a tela do rosto.
        "colors": {"F": "#ffd84d", "g": "#323b54", "G": "#9ee8ff"},
        "blink": {"G": "#ffffff"},
    },
    "bow": {
        "rows": _pad_rows(2, [
            ".......kkk....kkk.......",
            "......kBBBk..kBBBk......",
            "......kBbbkkkkbbBk......",
            "......kBBBkbbkBBBk......",
            ".......kkkkkkkkkk.......",
        ]),
        "colors": {"k": "#2a2238", "B": "#ff5e8a", "b": "#c42b5b"},
    },
    "headset": {
        "rows": _pad_rows(4, [
            "....kkkkkkkkkkkkkkkk....",
            "...kHHHHHHHHHHHHHHHHk...",
            "..kk................kk..",
            "..kk................kk..",
            ".kkk................kkk.",
            ".kEk................kEk.",
            ".kEk................kEk.",
            ".kDk................kDk.",
            ".kkk................kkk.",
            "..kk..........kMkkkkkk..",
            "..............kkk.......",
        ]),
        # Haste clara e conchas laranja: em cinza escuro, o fone se perdia no contorno do robô.
        "colors": {"k": "#2a2238", "H": "#8a94a8", "E": "#f07a55", "D": "#b84a3a", "M": "#38d973"},
        "blink": {"M": "#a6ffca"},
    },
    "crown": {
        "rows": _pad_rows(0, [
            ".....kk....kk....kk.....",
            ".....kGk..kGGk..kGk.....",
            ".....kGGkkGGGGkkGGk.....",
            ".....kGRGGGBBGGGRGk.....",
            ".....kDDDDDDDDDDDDk.....",
            ".....kkkkkkkkkkkkkk.....",
        ]),
        "colors": {"k": "#2a2238", "G": "#ffd84d", "D": "#d49a1a", "R": "#e84855", "B": "#48b8ff"},
        "blink": {"R": "#ff8f99", "B": "#a3ddff"},
    },
    "beanie": {
        "rows": _pad_rows(0, [
            "..........kkkk..........",
            ".........kPPPPk.........",
            "......kkkkkkkkkkkk......",
            "....kkBBBBBBBBBBBBkk....",
            "...kBBLBBBLBBBLBBLBBk...",
            "..kCCCCCCCCCCCCCCCCCCk..",
            "..kCcCcCcCcCcCcCcCcCCk..",
            "..kkkkkkkkkkkkkkkkkkkk..",
        ]),
        "colors": {"k": "#2a2238", "P": "#f4f1e8", "B": "#d94f4f", "L": "#f27c7c", "C": "#b83737", "c": "#8f2525"},
    },
}


def build_robot_accessory(name):
    spec = ROBOT_ACCESSORY_ART[name]
    rows = spec["rows"]
    frame0 = render_pixel_grid(rows, spec["colors"])
    frame1_colors = dict(spec["colors"])
    frame1_colors.update(spec.get("blink", {}))
    frame1 = render_pixel_grid(rows, frame1_colors)
    sheet = Image.new("RGBA", (48, 28))
    sheet.alpha_composite(frame0, (0, 0))
    sheet.alpha_composite(frame1, (24, 0))
    return sheet


# ---------------------------------------------------------------- prévias das plantas (public/plans/), na tela de criar (#126)


def shrink(image):
    """Metade do tamanho: chega para a tela de criar. O `reduce` é conta de inteiros, igual em toda versão do Pillow; o `resize` não é."""
    return image.reduce(2)


def fewer_colors(image):
    """256 cores: um terço dos bytes, sem diferença à vista. A conta é daqui, e não do `quantize`: num empate, ele escolhe uma cor no
    Windows e outra no Linux, e a conferência da CI acusava a diferença."""
    colors = sorted((color, count) for count, color in image.getcolors(image.width * image.height))
    groups = {}
    for color, count in colors:
        groups.setdefault(tuple(channel >> 3 for channel in color), []).append((color, count))
    ranked = sorted(groups.items(), key=lambda group: (-sum(count for _, count in group[1]), group[0]))[:256]
    palette, index = [], {}
    for i, (_, members) in enumerate(ranked):
        total = sum(count for _, count in members)
        palette.append(tuple((2 * sum(color[c] * count for color, count in members) + total) // (2 * total) for c in range(4)))
        index |= {color: i for color, _ in members}
    for color, _ in colors:
        if color not in index:
            index[color] = min(range(len(palette)), key=lambda i: (sum((a - b) ** 2 for a, b in zip(palette[i], color)), i))
    small = Image.new("P", image.size)
    small.putpalette(bytes(channel for color in palette for channel in color), "RGBA")
    raw = image.tobytes()
    small.putdata([index[tuple(raw[i:i + 4])] for i in range(0, len(raw), 4)])
    return small


def build_previews(tmj, tileset, props, doors):
    """A planta como o app a desenha, com a área das mesas sem piso (a tela põe o escolhido por baixo), e o piso com que ela começa."""
    cols, rows = tmj["width"], tmj["height"]
    layers = {layer["name"]: layer for layer in tmj["layers"]}
    values = {item["name"]: item["value"] for item in tmj["properties"]}
    main = {(x0 + x, y0 + y) for x0, y0, w, h in json.loads(values["mainArea"]) for y in range(h) for x in range(w)}
    plan, start = (Image.new("RGBA", (cols * T, rows * T)) for _ in range(2))
    for name in ("floor", "walls"):
        for i, gid in enumerate(layers[name]["data"]):
            cell = (i % cols, i // cols)
            if gid:
                target = start if name == "floor" and cell in main else plan
                target.alpha_composite(tile_of(tileset, gid), (cell[0] * T, cell[1] * T))
    objects = layers["objects"]["objects"]
    width, height = DOOR_FRAME
    row = 3 * list(door_styles()).index(values["doors"])
    for door in (item for item in objects if item["type"] == "door"):
        for part in (row, row + 2):
            plan.alpha_composite(doors.crop((0, part * height, width, (part + 1) * height)), (door["x"] - DOOR_MARGIN, door["y"]))
    pieces = [(item["properties"][0]["value"], item) for item in objects if item["type"] == "prop"]
    for sprite, prop in sorted(pieces, key=lambda piece: (furniture.place_of(piece[0]) != "rug", piece[1]["y"])):
        image = props[sprite][0]
        plan.alpha_composite(image, (round(prop["x"] - image.width / 2), prop["y"] - image.height))
    return fewer_colors(shrink(plan)), fewer_colors(shrink(start))


# ----------------------------------------------------------------


MAP_DIR = os.path.join("assets", "map")
SPRITES = os.path.join("packages", "client", "public", "sprites")
PLANS_DIR = os.path.join("packages", "client", "public", "plans")
PARTS_DIR = os.path.join(SPRITES, "parts")
CATALOG_FILE = os.path.join("packages", "protocol", "src", "people-catalog.ts")
PROPS_FILE = os.path.join("packages", "protocol", "src", "props-atlas.ts")


def build_props_file(props, places):
    """props-atlas.ts do protocolo: onde cada móvel está no atlas, o que ele bloqueia, onde vai e onde se senta nele."""
    lines = []
    for name, (x, y, w, h) in sorted(places.items()):
        entry = {"x": x, "y": y, "w": w, "h": h, "solid": props[name][1], "place": furniture.place_of(name), "seats": furniture.seats_of(name)}
        lines.append(f'  "{name}": {json.dumps(entry)},')
    head = "// Gerado por tools/art/build_art.py a partir de assets/lpc. Não edite.\nimport type { PropDef } from \"./props.js\";\n\n"
    return head + "export const PROPS_ATLAS: Readonly<Record<string, PropDef>> = {\n" + "\n".join(lines) + "\n};\n"


def generate(root, write_map=False):
    """Grava a arte sob `root`; devolve os caminhos gravados, relativos a `root` (sem os mapas)."""
    for directory in (MAP_DIR, SPRITES, PLANS_DIR, PARTS_DIR, os.path.dirname(CATALOG_FILE)):
        os.makedirs(os.path.join(root, directory), exist_ok=True)
    written = []

    def save_image(image, rel):
        image.save(os.path.join(root, rel), optimize=True)
        written.append(rel)

    def save_text(text, rel):
        with open(os.path.join(root, rel), "w", encoding="utf-8", newline="\n") as out:
            out.write(text)
        written.append(rel)

    tileset = build_tileset()
    save_image(tileset, os.path.join(MAP_DIR, "office.png"))
    props = build_props()
    atlas, places = pack({name: image for name, (image, _) in props.items()}, width=1024)
    save_image(atlas, os.path.join(SPRITES, "props.png"))
    save_text(build_props_file(props, places), PROPS_FILE)
    doors = build_doors(tileset)
    save_image(doors, os.path.join(SPRITES, "doors.png"))
    save_image(build_robot(), os.path.join(SPRITES, "robot.png"))
    for color in ROBOT_PALETTES:
        save_image(build_robot(color), os.path.join(SPRITES, f"robot-{color}.png"))
    for accessory in ROBOT_ACCESSORY_ART:
        save_image(build_robot_accessory(accessory), os.path.join(SPRITES, f"robot-acc-{accessory}.png"))
    parts = build_parts()
    for name, image in parts.items():
        save_image(image, os.path.join(PARTS_DIR, name))
    save_text(build_catalog(parts), CATALOG_FILE)
    if write_map:
        for (plan, look), tmj in plans.build_maps(TILE_NAMES, tileset.size).items():
            with open(os.path.join(root, MAP_DIR, plans.map_file(plan, look)), "w", encoding="utf-8", newline="\n") as out:
                json.dump(tmj, out, separators=(",", ":"))
                out.write("\n")
    # As prévias saem do mapa que está no repositório: mostram também o que for mudado nele pelo Tiled.
    maps = os.path.join(root if write_map else REPO, MAP_DIR)
    for plan in plans.PLANS:
        for look in ("cozy", *looks.LOOKS):
            with open(os.path.join(maps, plans.map_file(plan, look)), encoding="utf-8") as source:
                image, start = build_previews(json.load(source), tileset, props, doors)
            save_image(image, os.path.join(PLANS_DIR, f"{plan}-{look}.png"))
            if look == "cozy":  # os outros visuais começam num dos pisos da lista
                save_image(start, os.path.join(PLANS_DIR, f"{plan}-{look}-floor.png"))
    for name, blocks in looks.build_floors().items():
        floor = Image.new("RGBA", (looks.FLOOR_COLS * T, looks.FLOOR_ROWS * T))
        for i, block in enumerate(blocks):
            floor.paste(block, (i % looks.FLOOR_COLS * T, i // looks.FLOOR_COLS * T))
        save_image(shrink(floor), os.path.join(PLANS_DIR, f"floor-{name}.png"))
    return written


def same(generated, committed):
    """Os PNG comparam pelos pixels (os bytes mudam com a versão do zlib); o resto, byte a byte."""
    if not os.path.exists(committed):
        return False
    if generated.endswith(".png"):
        a, b = Image.open(generated).convert("RGBA"), Image.open(committed).convert("RGBA")
        return a.size == b.size and a.tobytes() == b.tobytes()
    with open(generated, "rb") as x, open(committed, "rb") as y:
        return x.read() == y.read()


def check():
    """Gera tudo numa pasta temporária e compara com o repositório. Devolve as diferenças."""
    with tempfile.TemporaryDirectory() as tmp:
        written = generate(tmp)
        differences = [rel for rel in written if not same(os.path.join(tmp, rel), os.path.join(REPO, rel))]
        produced = {name for name in os.listdir(os.path.join(tmp, PARTS_DIR))}
    committed_parts = os.path.join(REPO, PARTS_DIR)
    if os.path.isdir(committed_parts):
        differences += [os.path.join(PARTS_DIR, name) + " (não é gerado)" for name in sorted(os.listdir(committed_parts)) if name not in produced]
    return differences


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--map", action="store_true", help="reescreve os mapas de assets/map/")
    parser.add_argument("--check", action="store_true", help="confere que a arte do repositório sai de assets/lpc e assets/ulpc")
    parser.add_argument("--out", default=REPO, help="raiz onde gravar (padrão: o repositório)")
    args = parser.parse_args()
    if args.check:
        differences = check()
        for rel in differences:
            print("diferente:", rel.replace(os.sep, "/"))
        print("a arte do repositório confere com assets/lpc e assets/ulpc" if not differences else f"{len(differences)} arquivo(s) diferente(s)")
        sys.exit(1 if differences else 0)
    generate(args.out, args.map)
    print("arte gerada em", args.out)


if __name__ == "__main__":
    main()

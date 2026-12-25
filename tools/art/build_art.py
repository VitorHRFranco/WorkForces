#!/usr/bin/env python3
"""Gera a arte do escritório a partir do LPC Revised (OGA-BY 3.0; créditos em assets/CREDITS.md).

Uso, na raiz do repositório (precisa de Python 3.10+ e Pillow):
    python tools/art/build_art.py          # refaz as imagens, as peças do personagem, o props.json e o catálogo
    python tools/art/build_art.py --map    # também reescreve assets/map/office.tmj (perde edições feitas no Tiled)
    python tools/art/build_art.py --check  # confere que a arte do repositório sai de assets/lpc (sai com 1 se não)

Os arquivos do LPC vêm de assets/lpc/, copiados por tools/art/vendor_lpc.py (do commit em catalog.LPC_COMMIT). O gerador
não acessa a rede.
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

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
LPC_DIR = os.path.join(REPO, "assets", "lpc")
T = 32
WALL_FILL = (58, 52, 70, 255)  # #3a3446, por baixo das bordas do topo da parede
BACKGROUND = "#2e2a3a"

# O gerador só pode pedir os arquivos que vendor_lpc.py copia: os móveis e tiles e as peças do catálogo.
ALLOWED = set(catalog.STATIC_FILES) | {path for piece in catalog.PIECES for files in catalog.piece_files(piece).values() for path in files}


def lpc(path):
    """Abre um arquivo do LPC copiado em assets/lpc/."""
    if path not in ALLOWED:
        raise SystemExit(f"build_art: {path} não está em catalog.STATIC_FILES nem nas peças do catálogo")
    local = os.path.join(LPC_DIR, *path.split("/"))
    if not os.path.exists(local):
        raise SystemExit(f"build_art: falta assets/lpc/{path}; rode python tools/art/vendor_lpc.py")
    return Image.open(local).convert("RGBA")


def trim(image):
    box = image.getchannel("A").getbbox()
    return image.crop(box) if box else image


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
)
TILE_COLUMNS = 8


def build_tileset():
    tiles = {}
    wood = lpc("Structure/Floor/Wood Floor A.png").crop((96, 0, 128, 96))
    for i in range(3):
        tiles[f"wood-{i}"] = wood.crop((0, 32 * i, 32, 32 * i + 32))
    tiles["carpet"] = lpc("Structure/Floor/Geometric Carpet C.png").crop((160, 0, 192, 32))
    tiles["tile"] = lpc("Structure/Floor/Tile A.png").crop((32, 0, 64, 32))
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
    rows = (len(TILE_NAMES) + TILE_COLUMNS - 1) // TILE_COLUMNS
    sheet = Image.new("RGBA", (TILE_COLUMNS * T, rows * T))
    for index, name in enumerate(TILE_NAMES):
        sheet.alpha_composite(tiles[name], ((index % TILE_COLUMNS) * T, (index // TILE_COLUMNS) * T))
    return sheet


# ---------------------------------------------------------------- props (sprites/props.png + props.json)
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
    furniture = "Objects/Furniture/"
    desk = lpc(furniture + "Desk, Office.png")
    laptop = lpc("Objects/Small Items/Laptop.png")
    chair = lpc(furniture + "Seating/Chair, Office.png")
    planter = lpc(furniture + "Planter.png")
    card = lpc(furniture + "Table, Card.png")
    paint = lpc("Objects/Wall Items/Paintings, Abstract.png")
    posters = lpc("Objects/Wall Items/Posters.png")
    table_left, table_mid, table_right = (card.crop((x, 128, x + 32, 189)) for x in (0, 32, 64))
    # Estilos da mesa (DeskStyle do protocolo): a cor da mesa, a do notebook e um enfeite no chão ao lado.
    desk_colors = {"black": (0, 64, 64, 128), "white": (64, 64, 128, 128), "wood": (128, 64, 192, 128), "gray": (0, 128, 64, 192)}
    laptop_colors = {"dark": (32, 0, 64, 32), "light": (96, 0, 128, 32)}
    plants = {"bromeliad": (96, 0, 128, 34), "flowers": (128, 0, 160, 34)}

    def styled_desk(color, laptop_color):
        return composite((64, 64), [(desk.crop(desk_colors[color]), (0, 0)), (laptop.crop(laptop_colors[laptop_color]), (16, 2))])

    props = {
        "desk-wood": (styled_desk("wood", "dark"), [-29, -21, 58, 21]),  # as duas do mapa
        "desk-white": (styled_desk("white", "light"), [-29, -21, 58, 21]),
        "chair-back": (trim(chair.crop((0, 0, 32, 34))), None),  # vista de costas: quem senta olha para cima
        "chair-front": (trim(chair.crop((0, 40, 32, 82))), None),  # vista de frente, com o assento à mostra
        "plant-tree": (trim(planter.crop((64, 0, 96, 84))), [-10, -12, 20, 12]),
        "plant-fern": (trim(planter.crop((128, 34, 160, 84))), [-10, -10, 20, 10]),
        "bookcase": (trim(lpc(furniture + "Cabinet.png").crop((64, 96, 128, 172))), [-32, -16, 64, 16]),
        "sofa": (trim(lpc(furniture + "Seating/Sofa, Casual A.png").crop((320, 0, 416, 64))), [-46, -20, 92, 20]),
        "armchair-back": (trim(lpc(furniture + "Seating/Chair, Sofa A.png").crop((96, 96, 128, 128))), [-12, -10, 24, 10]),
        "coffee-table": (trim(lpc(furniture + "Table, Ornate Wood.png").crop((8, 35, 56, 60))), [-22, -12, 44, 12]),
        "floor-lamp": (trim(lpc(furniture + "Lighting, Floor.png").crop((0, 0, 32, 54))), [-6, -6, 12, 6]),
        "water-cooler": (trim(lpc(furniture + "Water Cooler.png").crop((0, 0, 32, 64))), [-10, -10, 20, 10]),
        "copier": (trim(lpc(furniture + "Copy Machine.png").crop((0, 0, 64, 64))), [-28, -18, 56, 18]),
        "vending": (trim(lpc(furniture + "Vending Machine.png").crop((16, 0, 56, 64))), [-20, -20, 40, 20]),
        "tv": (trim(lpc(furniture + "TV, Widescreen.png").crop((230, 0, 316, 64))), None),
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
        props[f"deco-{name}"] = (trim(planter.crop(box)), None)  # no chão, sem bloquear a passagem
    return props


# ---------------------------------------------------------------- portas (sprites/doors.png)
# Desenho próprio, com as cores das bordas da parede. As portas ficam só em paredes horizontais, vistas de frente: numa parede
# vertical, vista de cima, uma porta não tem como parecer uma. As duas folhas giram para longe de quem olha ou para perto, como
# as portas do LPC, e o cliente escolhe o lado pelo de quem chega.

DOOR_FRAME = (128, 128)
DOOR_MARGIN = 32  # o que sobra de cada lado do vão, para as folhas que abrem em leque
# O giro de cada quadro, para cima (longe de quem olha) e para baixo (perto). Para baixo há espaço, e as folhas passam dos 90 graus.
DOOR_ANGLES = {-1: (0, 28, 54, 74), 1: (0, 38, 78, 128)}
DOOR_COLORS = {  # contorno, luz, folha, puxador
    "wood": ("#4a2a20", "#9a5b3a", "#74402b", "#e8c170"),
    "closed": ("#3a1210", "#a8392a", "#7a1f17", "#e8c170"),
}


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


def front_door(colors, angle, way):
    """O vão de uma parede horizontal: na face dela, o batente com as folhas. O topo da parede é outro quadro (`build_doors`)."""
    image = Image.new("RGBA", (64, DOOR_FRAME[1]))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 32, 63, 95), fill="#c4b59f")
    draw.line((0, 32, 63, 32), fill="#4b4b60")
    draw.rectangle((0, 33, 63, 34), fill="#e3e7d3")
    for x, edge in ((0, "#6f6464"), (1, "#e3e7d3"), (62, "#e3e7d3"), (63, "#6f6464")):
        draw.line((x, 33 if edge == "#6f6464" else 35, x, 95), fill=edge)
    draw.rectangle((4, 38, 59, 95), fill="#3a3446")
    draw.rectangle((5, 39, 58, 95), fill=(0, 0, 0, 0))
    if angle:
        draw.rectangle((5, 39, 58, 41), fill="#2a2433")  # a sombra do batente, no alto do vão
    frame = Image.new("RGBA", DOOR_FRAME)
    frame.paste(image, (DOOR_MARGIN, 0))
    leaves = Image.new("RGBA", DOOR_FRAME)
    leaf = turned_leaf(front_leaf(colors), angle, way)
    leaves.alpha_composite(leaf, (DOOR_MARGIN + 5 - 27, 39))
    leaves.alpha_composite(leaves.transpose(Image.FLIP_LEFT_RIGHT))
    if way < 0:
        leaves.paste((0, 0, 0, 0), (0, 0, DOOR_FRAME[0], 42 if angle else 39))  # as que vão para longe somem atrás do batente
    frame.alpha_composite(leaves)
    return frame


def build_doors(tileset):
    """sprites/doors.png: uma linha por cor (madeira; vermelha, a da sala fechada), com os passos de cada lado para onde ela abre.
    Na última linha, o topo da parede que passa por cima do vão: separado, porque fica translúcido com alguém embaixo dele."""
    width, height = DOOR_FRAME
    index = TILE_NAMES.index("top-h-mid")
    x, y = index % TILE_COLUMNS * T, index // TILE_COLUMNS * T
    wall_top = tileset.crop((x, y, x + T, y + T))
    sheet = Image.new("RGBA", (sum(map(len, DOOR_ANGLES.values())) * width, (len(DOOR_COLORS) + 1) * height))
    for row, colors in enumerate(DOOR_COLORS.values()):
        frames = [front_door(colors, angle, way) for way, angles in DOOR_ANGLES.items() for angle in angles]
        for column, frame in enumerate(frames):
            sheet.paste(frame, (column * width, row * height))
    # Passa 1 px de cada lado do vão (as colunas são iguais): sem isso, num zoom quebrado, o chão aparece num risco entre ele e a parede.
    for left in (-1, T - 1, T + 1):
        sheet.paste(wall_top, (DOOR_MARGIN + left, len(DOOR_COLORS) * height))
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
LAYER_ORDER = ["hair-behind", "body", "feet", "legs", "top", "suspenders", "cardigan", "bowtie", "head", "brows", "beard", "glasses", "hair"]

# Os ids de cada campo da aparência, na ordem do catálogo.
CATEGORIES = {
    "HAIR_STYLES": ("medium-", "short-"),
    "BEARDS": ("facial-",),
    "BROWS": ("brows-",),
    "TOPS": ("shirt-",),
    "LEGS": ("pants-", "shorts-"),
    "FEET": ("shoes", "boots", "socks-"),
    "GLASSES": ("glasses-",),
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
    return {
        part_name(piece["id"], body, layer): band(files)
        for piece in catalog.PIECES
        for (body, layer), files in catalog.piece_files(piece).items()
    }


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
        }
        for kind, skin, hair, hair_color, shirt, shirt_color, pants, pants_color in PEOPLE
    ]


def parts_index():
    """Para cada peça: a família e o arquivo (ou um por corpo), e a camada de trás quando houver."""
    index = {}
    for piece in catalog.PIECES:
        files = catalog.piece_files(piece)
        entry = {"family": piece["family"]}
        if (None, "") in files:
            entry["file"] = part_name(piece["id"], None, "")
        else:
            entry["byBody"] = {body: part_name(piece["id"], body, "") for body in catalog.BODIES}
        if (None, "_Behind") in files:
            entry["behind"] = part_name(piece["id"], None, "_Behind")
        index[piece["id"]] = entry
    return index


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


def build_catalog():
    """O catálogo do personagem (packages/protocol/src/people-catalog.ts), lido pelo protocolo, pelo cliente e pelo servidor."""
    with open(os.path.join(LPC_DIR, "ramps.json"), encoding="utf-8") as source:
        ramps = json.load(source)
    ids = [piece["id"] for piece in catalog.PIECES]
    constants = {
        "BODIES": list(catalog.BODIES),
        "SKINS": catalog.SKINS,
        "HAIR_COLORS": catalog.HAIR_COLORS,
        "CLOTHING_COLORS": catalog.CLOTHING_COLORS,
        "METALS": catalog.METALS,
        **{name: [i for i in ids if i.startswith(prefixes)] for name, prefixes in CATEGORIES.items()},
        "RAMPS": ramps,
        "PARTS": parts_index(),
        "LAYER_ORDER": LAYER_ORDER,
        "LEGACY": legacy_appearances(),
    }
    lines = [
        "// Gerado por tools/art/build_art.py a partir de assets/lpc. Não edite.",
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


# ---------------------------------------------------------------- mapa (assets/map/office.tmj), só com --map

# O salão à esquerda; à direita, o lounge e a sala de reunião lado a lado, com as portas para o corredor que passa embaixo deles.
GW, GH = 34, 15
LOUNGE, MEETING = 17, 25  # a coluna da parede esquerda de cada sala
ROOMS_BOTTOM = 9  # a linha da parede de baixo das salas, onde ficam as portas
DOORS = (22, 23, 30, 31)  # as colunas da porta do lounge e da porta da sala de reunião


def desk_units():
    """Canto de cada mesa (ux, uy), na ordem dos ids mesa-1..mesa-8."""
    return [(40 + 120 * i, uy) for uy in (128, 320) for i in range(4)]


def build_map(tileset_size):
    gid = {name: index + 1 for index, name in enumerate(TILE_NAMES)}
    floor = [[0] * GW for _ in range(GH)]
    walls = [[0] * GW for _ in range(GH)]
    cells = {(x, y) for x in range(GW) for y in (0, GH - 1)} | {(x, y) for y in range(GH) for x in (0, GW - 1)}
    cells |= {(x, y) for x in (LOUNGE, MEETING) for y in range(ROOMS_BOTTOM + 1)}
    cells |= {(x, ROOMS_BOTTOM) for x in range(LOUNGE, GW) if x not in DOORS}

    for y in range(1, GH - 1):
        for x in range(1, GW - 1):
            if (x, y) in cells:
                continue
            if x < LOUNGE or y > ROOMS_BOTTOM:
                floor[y][x] = gid[f"wood-{y % 3}"]
            else:
                floor[y][x] = gid["carpet" if x < MEETING else "tile"]

    def face(x0, x1, y):
        for x in range(x0, x1):
            walls[y][x] = gid[f"face-top-{x % 3}"]
            walls[y + 1][x] = gid[f"face-bottom-{x % 3}"]

    face(1, LOUNGE, 1)
    face(LOUNGE + 1, MEETING, 1)
    face(MEETING + 1, GW - 1, 1)
    face(LOUNGE, 22, ROOMS_BOTTOM + 1)
    face(24, 30, ROOMS_BOTTOM + 1)
    face(32, GW - 1, ROOMS_BOTTOM + 1)

    for (x, y) in cells:
        n, s, e, w = (x, y - 1) in cells, (x, y + 1) in cells, (x + 1, y) in cells, (x - 1, y) in cells
        # O topo da parede segue por cima das portas, sem emenda.
        e = e or (y == ROOMS_BOTTOM and x + 1 in DOORS)
        w = w or (y == ROOMS_BOTTOM and x - 1 in DOORS)
        if (e or w) and not (n or s):
            name = "top-h-mid" if (e and w) else ("top-h-left" if e else "top-h-right")
        elif (n or s) and not (e or w):
            name = "top-v-mid" if (n and s) else ("top-v-top" if s else "top-v-bot")
        else:
            name = "top-single"
        walls[y][x] = gid[name]

    objects = []

    def add(kind, x, y, name="", width=0, height=0, **properties):
        item = {"id": len(objects) + 1, "name": name, "type": kind, "x": x, "y": y, "width": width, "height": height, "rotation": 0, "visible": True}
        if width == 0:
            item["point"] = True
        if properties:
            item["properties"] = [{"name": key, "type": "string", "value": value} for key, value in properties.items()]
        objects.append(item)

    add("spawn", 288, 284, "entrada")
    units = desk_units()
    for index, (ux, uy) in enumerate(units):
        add("desk", ux - 4, uy + 16, f"mesa-{index + 1}", 120, 88)
    for index, (ux, uy) in enumerate(units):
        for dx, dy in ((78, 58), (102, 72), (78, 88)):
            add("robot", ux + dx, uy + dy, desk=f"mesa-{index + 1}")
    seats = [(ux + 32, uy + 70, "up") for ux, uy in units]
    seats += [(886 + 36 * i, 158, "down") for i in range(4)]
    seats += [(886 + 36 * i, 228, "up") for i in range(4)]
    seats += [(626, 150, "down"), (670, 150, "down"), (618, 234, "up"), (678, 234, "up")]
    for x, y, direction in seats:
        add("seat", x, y, dir=direction)

    props = []
    for index, (ux, uy) in enumerate(units):
        props.append(("desk-wood" if index % 2 == (index // 4) % 2 else "desk-white", ux + 32, uy + 51))
        props.append(("chair-back", ux + 32, uy + 72))  # encostada na mesa, 2 px abaixo do assento
    props += [
        ("painting-a", 133, 77), ("poster-a", 368, 74), ("poster-b", 429, 76), ("painting-b", 627, 73),
        ("copier", 232, 106), ("water-cooler", 292, 104),
        ("plant-tree", 48, 126), ("plant-fern", 46, 276), ("plant-fern", 526, 126),
        ("bookcase", 752, 108), ("sofa", 648, 142), ("coffee-table", 648, 186), ("armchair-back", 618, 238),
        ("armchair-back", 678, 238), ("floor-lamp", 590, 136), ("plant-tree", 782, 282), ("vending", 778, 202),
        ("tv", 940, 81), ("whiteboard", 1015, 82), ("meeting-table", 944, 190), ("plant-fern", 846, 284), ("plant-fern", 1040, 284),
        ("painting-b", 610, 361), ("poster-a", 668, 362), ("painting-a", 866, 361), ("poster-b", 926, 364),
    ]
    props += [("chair-front", 886 + 36 * i, 154) for i in range(4)]
    props += [("chair-back", 886 + 36 * i, 230) for i in range(4)]
    for sprite, x, y in props:
        add("prop", x, y, sprite=sprite)
    # A sala vai até o pé da porta: quem não pode entrar para no corredor, na frente dela.
    add("room", 800, 0, "reuniao", 256, 384, label="Sala de reunião")
    add("door", 704, 288, "porta-lounge", 64, 32)
    add("door", 960, 288, "porta-reuniao", 64, 32, room="reuniao")

    add("board", 983, 40, "quadro-reuniao", 64, 42, room="reuniao")

    layer = lambda layer_id, name, data, **extra: {
        "id": layer_id, "name": name, "type": "tilelayer", "x": 0, "y": 0, "width": GW, "height": GH,
        "opacity": 1, "visible": True, "data": [tile for row in data for tile in row], **extra,
    }
    width, height = tileset_size
    return {
        "type": "map", "version": "1.10", "tiledversion": "1.11.2", "orientation": "orthogonal", "renderorder": "right-down",
        "infinite": False, "width": GW, "height": GH, "tilewidth": T, "tileheight": T, "backgroundcolor": BACKGROUND,
        "nextlayerid": 4, "nextobjectid": len(objects) + 1,
        "tilesets": [{
            "firstgid": 1, "name": "lpc-office", "image": "office.png", "imagewidth": width, "imageheight": height,
            "tilewidth": T, "tileheight": T, "columns": TILE_COLUMNS, "tilecount": (width // T) * (height // T), "margin": 0, "spacing": 0,
        }],
        "layers": [
            layer(1, "floor", floor),
            layer(2, "walls", walls, properties=[{"name": "collides", "type": "bool", "value": True}]),
            {"id": 3, "name": "objects", "type": "objectgroup", "x": 0, "y": 0, "opacity": 1, "visible": True, "draworder": "topdown", "objects": objects},
        ],
    }


# ----------------------------------------------------------------


MAP_DIR = os.path.join("assets", "map")
SPRITES = os.path.join("packages", "client", "public", "sprites")
PARTS_DIR = os.path.join(SPRITES, "parts")
GAME = os.path.join("packages", "client", "src", "game")
CATALOG_FILE = os.path.join("packages", "protocol", "src", "people-catalog.ts")


def generate(root, write_map=False):
    """Grava a arte sob `root`; devolve os caminhos gravados, relativos a `root` (sem o mapa)."""
    for directory in (MAP_DIR, SPRITES, PARTS_DIR, GAME, os.path.dirname(CATALOG_FILE)):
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
    atlas, places = pack({name: image for name, (image, _) in props.items()})
    save_image(atlas, os.path.join(SPRITES, "props.png"))
    lines = [f'  "{name}": {json.dumps({"x": x, "y": y, "w": w, "h": h, "solid": props[name][1]})}' for name, (x, y, w, h) in sorted(places.items())]
    save_text("{\n" + ",\n".join(lines) + "\n}\n", os.path.join(GAME, "props.json"))
    save_image(build_doors(build_tileset()), os.path.join(SPRITES, "doors.png"))
    save_image(build_robot(), os.path.join(SPRITES, "robot.png"))
    for color in ROBOT_PALETTES:
        save_image(build_robot(color), os.path.join(SPRITES, f"robot-{color}.png"))
    for accessory in ROBOT_ACCESSORY_ART:
        save_image(build_robot_accessory(accessory), os.path.join(SPRITES, f"robot-acc-{accessory}.png"))
    for name, image in build_parts().items():
        save_image(image, os.path.join(PARTS_DIR, name))
    save_text(build_catalog(), CATALOG_FILE)
    if write_map:
        with open(os.path.join(root, MAP_DIR, "office.tmj"), "w", encoding="utf-8", newline="\n") as out:
            json.dump(build_map(tileset.size), out, separators=(",", ":"))
            out.write("\n")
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
    parser.add_argument("--map", action="store_true", help="reescreve assets/map/office.tmj")
    parser.add_argument("--check", action="store_true", help="confere que a arte do repositório sai de assets/lpc")
    parser.add_argument("--out", default=REPO, help="raiz onde gravar (padrão: o repositório)")
    args = parser.parse_args()
    if args.check:
        differences = check()
        for rel in differences:
            print("diferente:", rel.replace(os.sep, "/"))
        print("a arte do repositório confere com assets/lpc" if not differences else f"{len(differences)} arquivo(s) diferente(s)")
        sys.exit(1 if differences else 0)
    generate(args.out, args.map)
    print("arte gerada em", args.out)


if __name__ == "__main__":
    main()

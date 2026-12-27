"""O catálogo do personagem e os arquivos do LPC que o projeto usa.

Uma fonte só para `vendor_lpc.py` e `vendor_ulpc.py` (que copiam os arquivos para assets/lpc/ e assets/ulpc/) e para
`build_art.py` (que gera a arte a partir deles). As pastas e as cores foram conferidas nos commits fixados aqui.
"""

LPC_COMMIT = "f07f7f5892e67c932c68f70bb04472f2c64e46bc"

BODIES = {"feminine": "Feminine, Thin", "masculine": "Masculine, Thin"}

# Cores com nome de cada família de rampa, como as subpastas de cor do LPC. As peles de fantasia (_Alternate Colors) ficam de fora.
SKINS = ["Bronze", "Brown", "Coffee", "Honey", "Ivory", "Peach", "Porcelain", "Tan", "Tawny"]
HAIR_COLORS = [
    "Ash Brown", "Black", "Blonde", "Blue", "Brown", "Charcoal", "Chestnut", "Gray", "Green", "Orange",
    "Pink", "Platinum", "Purple", "Raven", "Red", "Ruby", "Silver", "Teal", "Violet", "White",
]
CLOTHING_COLORS = [
    "Aegean", "Amber", "Amethyst", "Apple", "Apricot", "Azure", "Beige", "Black", "Blue", "Blue Violet",
    "Bronze", "Brown", "Cerise", "Cerulean", "Charcoal", "Chocolate", "Coffee", "Coral", "Cornflower", "Cyan",
    "Denim", "Dove", "Emerald", "Fern", "Forest", "Garnet", "Gray", "Green", "Heather", "Honey",
    "Ice", "Indigo", "Ivory", "Lavender", "Leather", "Lemon", "Linen", "Mauve", "Midnight", "Mint",
    "Mustard", "Navy", "Neptune", "Oak", "Ochre", "Olivine", "Orange", "Peach", "Pearl", "Periwinkle",
    "Pink", "Plum", "Porcelain", "Powder", "Purple", "Red", "Red Orange", "Royal", "Salmon", "Sepia",
    "Shadow", "Silver", "Sky", "Smoke", "Soot", "Spring", "Swamp", "Tan", "Tawny", "Teal",
    "Tumeric", "Umber", "White", "Wine", "Yellow",
]
METALS = ["Brass", "Bronze", "Copper", "Gold", "Iron", "Silver", "Steel"]

# Família de rampa: a cor de referência (a que vai para assets/lpc/), as cores com nome e a peça de amostra de onde as
# rampas saem (comparando a amostra em todas as cores).
FAMILIES = {
    "skin": {"reference": "Peach", "colors": SKINS, "probes": ["Characters/Body/Body 02 - Masculine, Thin", "Characters/Head/Head 02 - Masculine"]},
    "hair": {"reference": "Brown", "colors": HAIR_COLORS, "probes": ["Characters/Hair/Short 02 - Parted"]},
    "clothing": {"reference": "Cornflower", "colors": CLOTHING_COLORS, "probes": ["Characters/Clothing/Masculine, Thin/Torso/Shirt 04 - T-shirt"]},
    "metal": {"reference": "Steel", "colors": METALS, "probes": ["Characters/Head Accessories/Eyewear 01 - Glasses"]},
}

ANIMS = ["Walk", "Idle", "Sitting"]


def _clothing(part):
    """Pasta de uma roupa: depende do corpo ({body} vira o nome da pasta do corpo)."""
    return "Characters/Clothing/{body}/" + part


# Uma entrada por peça: id, família e pasta no LPC. "{body}" na pasta marca a peça que depende do corpo (uma pasta por corpo).
# "behind": a peça tem a camada _Behind (desenhada antes do corpo).
PIECES = [
    {"id": "body", "family": "skin", "folder": "Characters/Body/{body_folder}"},
    {"id": "head", "family": "skin", "folder": "Characters/Head/{head_folder}"},
    *[{"id": f"medium-{n:02}", "family": "hair", "folder": f"Characters/Hair/Medium {n:02} - {name}", "behind": n in (1, 2)}
      for n, name in enumerate(["Page", "Curly", "Idol", "Bangs & Bun", "Cornrows", "Dreadlocks", "Bob, Side Part",
                                "Bob, Bangs", "Twists", "Twists, Fade"], start=1)],
    *[{"id": f"short-{n:02}", "family": "hair", "folder": f"Characters/Hair/Short {n:02} - {name}"}
      for n, name in enumerate(["Buzzcut", "Parted", "Curly", "Cowlick", "Natural", "Balding", "Flat Top", "Flat Top, Fade"], start=1)],
    *[{"id": f"facial-{n:02}", "family": "hair", "folder": f"Characters/Hair/Facial Hair {n:02} - {name}"}
      for n, name in enumerate(["Walrus Mustache", "Chevron Mustache", "Handlebar Mustache", "Lampshade Mustache",
                                "Horseshoe Mustache", "Trimmed Beard", "Medium Beard"], start=1)],
    {"id": "brows-01", "family": "hair", "folder": "Characters/Hair/Eyebrows 01 - Thin Eyebrows"},
    {"id": "brows-02", "family": "hair", "folder": "Characters/Hair/Eyebrows 02 - Thick Eyebrows"},
    *[{"id": f"shirt-{n:02}", "family": "clothing", "folder": _clothing(f"Torso/Shirt {n:02} - {name}")}
      for n, name in enumerate(["Longsleeve Shirt", "V-neck Longsleeve Shirt", "Scoop Longsleeve Shirt", "T-shirt",
                                "V-neck T-shirt", "Scoop T-shirt", "Buttoned Longsleeve Shirt", "Buttoned T-shirt", "Polo"], start=1)],
    {"id": "cardigan", "family": "clothing", "folder": _clothing("Torso 2/Sweater 01 - Cardigan")},
    {"id": "suspenders", "family": "clothing", "folder": _clothing("Torso 2/Accessory 01 - Suspenders")},
    *[{"id": f"pants-{n:02}", "family": "clothing", "folder": _clothing(f"Legs/Pants {n:02} - {name}")}
      for n, name in enumerate(["Hose", "Leggings", "Pants", "Cuffed Pants", "Overalls"], start=1)],
    {"id": "shorts-01", "family": "clothing", "folder": _clothing("Legs/Shorts 01 - Shorts")},
    {"id": "shorts-02", "family": "clothing", "folder": _clothing("Legs/Shorts 02 - Short Shorts")},
    {"id": "shoes", "family": "clothing", "folder": _clothing("Feet/Shoes 01 - Shoes")},
    {"id": "boots", "family": "clothing", "folder": _clothing("Feet/Shoes 02 - Boots")},
    {"id": "socks-ankle", "family": "clothing", "folder": _clothing("Feet/Socks 01 - Ankle Socks")},
    {"id": "socks-high", "family": "clothing", "folder": _clothing("Feet/Socks 02 - High Socks")},
    {"id": "bowtie", "family": "clothing", "folder": _clothing("Accessories/Neckwear 01 - Bowtie")},
    {"id": "glasses-01", "family": "metal", "folder": "Characters/Head Accessories/Eyewear 01 - Glasses"},
    {"id": "glasses-02", "family": "metal", "folder": "Characters/Head Accessories/Eyewear 02 - Halfmoon Glasses"},
]

# Pasta do corpo e da cabeça de cada corpo.
BODY_FOLDERS = {"feminine": "Body 01 - Feminine, Thin", "masculine": "Body 02 - Masculine, Thin"}
HEAD_FOLDERS = {"feminine": "Head 01 - Feminine", "masculine": "Head 02 - Masculine"}


def piece_folders(piece):
    """As pastas de uma peça: {corpo: pasta} para as que dependem do corpo, {None: pasta} para as outras."""
    folder = piece["folder"]
    if not any(key in folder for key in ("{body}", "{body_folder}", "{head_folder}")):
        return {None: folder}
    return {
        body: folder.format(body=BODIES[body], body_folder=BODY_FOLDERS[body], head_folder=HEAD_FOLDERS[body])
        for body in BODIES
    }


# Os móveis e tiles que build_art.py usa (o gerador só pode pedir estes arquivos ou os das peças).
STATIC_FILES = [
    "Structure/Floor/Wood Floor A.png",
    "Structure/Floor/Geometric Carpet C.png",
    "Structure/Floor/Tile A.png",
    "Structure/Walls/Brick Wall A.png",
    "Structure/Walls/Grainy Plain Wall.png",
    "Structure/Walls/Half-Wall Paneling A.png",
    "Structure/Wall Borders/Plain Smooth Border.png",
    "Objects/Furniture/Desk, Office.png",
    "Objects/Small Items/Boxes.png",
    "Objects/Small Items/Coffee Maker.png",
    "Objects/Small Items/Laptop.png",
    "Objects/Furniture/Seating/Chair, Office.png",
    "Objects/Furniture/Planter.png",
    "Objects/Furniture/Table, Card.png",
    "Objects/Wall Items/Paintings, Abstract.png",
    "Objects/Wall Items/Posters.png",
    "Objects/Furniture/Cabinet.png",
    "Objects/Furniture/Seating/Sofa, Casual A.png",
    "Objects/Furniture/Seating/Chair, Sofa A.png",
    "Objects/Furniture/Table, Ornate Wood.png",
    "Objects/Furniture/Lighting, Floor.png",
    "Objects/Furniture/Water Cooler.png",
    "Objects/Furniture/Copy Machine.png",
    "Objects/Furniture/Vending Machine.png",
    "Objects/Furniture/TV, Widescreen.png",
    "Objects/Furniture/Bin.png",
    "Objects/Furniture/Fridge.png",
    # Só para decorar (#127, furniture.py)
    "Objects/Furniture/End Table.png",
    "Objects/Furniture/Rugs/Diamond Rug, tiling.png",
    "Objects/Furniture/Rugs/Swirling Vine Rug.png",
    "Objects/Furniture/Seating/Bar Stools.png",
    "Objects/Furniture/Seating/Ottoman, Medium A.png",
    "Objects/Wall Items/Mirrors.png",
    "Objects/Wall Items/Paintings, Landscape.png",
    "Objects/Wall Items/Paintings, Still Life.png",
]

PALETTE_FILE = "_ Palette/palette.json"


def piece_files(piece):
    """Os arquivos da peça na cor de referência: {(corpo, camada): [caminhos, um por pose]}; camada é "" ou "_Behind"."""
    reference = FAMILIES[piece["family"]]["reference"]
    files = {}
    for body, folder in piece_folders(piece).items():
        layers = [""] + (["_Behind"] if piece.get("behind") else [])
        for layer in layers:
            base = f"{folder}/{layer}/{reference}" if layer else f"{folder}/{reference}"
            files[(body, layer)] = [f"{base}/{anim}.png" for anim in ANIMS]
    return files


# ---------------------------------------------------------------- peças da #128 e da #129
# O LPC Revised não tem mais cabelos nem roupas que o app não use. Estas vêm da coleção LPC Universal, que tem os mesmos corpos e
# as mesmas rampas de 6 tons (só as peças com OGA-BY 3.0 ou CC0: vendor_ulpc.py confere), ou são desenhadas em people_pieces.py.

ULPC_COMMIT = "505d947928f051c420a5e7edd495e7649c21855c"
# "Feminine, Thin" e "Masculine, Thin" do LPC Revised são estes corpos no LPC Universal.
ULPC_BODIES = {"feminine": "female", "masculine": "teen"}
ULPC_ANIMS = ["walk", "idle", "sit"]

# id, pasta em spritesheets/hair/ e se o cabelo vem em duas camadas (bg, atrás do corpo, e fg).
ULPC_HAIR = [
    ("short-09", "afro", False),
    ("short-10", "jewfro", False),
    ("short-11", "plain", False),
    ("short-12", "parted_side_bangs", False),
    ("medium-11", "lob", False),
    ("medium-12", "curls_large", True),
    ("long-01", "curly_long", False),
    ("long-02", "dreadlocks_long", False),
    ("long-03", "long_straight", False),
    ("long-04", "long_center_part", True),
    ("long-05", "wavy", True),
    ("long-06", "sara", True),
    ("long-07", "xlong", True),
    ("tied-01", "ponytail2", True),
    ("tied-02", "high_ponytail", True),
    ("tied-03", "half_up", False),
    ("tied-04", "braid", True),
    ("tied-05", "long_tied", True),
]

_ULPC_TOP = "torso/clothes/{}/{{body}}"

# Uma entrada por peça: id, a lista do catálogo em que entra (`slot`), a família e de onde vem.
# "ulpc": a pasta em spritesheets/ ("{body}" marca a que depende do corpo); "sitting": a pasta de onde sai a pose sentada, quando a
# peça não tem. "over": desenho próprio por cima dessa peça do LPC Revised, uma por corpo. Sem nenhum dos dois: desenho próprio.
# "covers": o chapéu esconde o cabelo que passaria acima da aba; as tiaras não.
EXTRA_PIECES = [
    *[{"id": piece, "slot": "HAIR_STYLES", "family": "hair", "ulpc": f"hair/{folder}/adult", "behind": layers} for piece, folder, layers in ULPC_HAIR],
    {"id": "santa-beard", "slot": "BEARDS", "family": "hair", "ulpc": "beards/beard/winter/male", "fixed": True},
    {"id": "shirt-10", "slot": "TOPS", "family": "clothing", "ulpc": _ULPC_TOP.format("sleeveless/sleeveless2")},
    {"id": "shirt-11", "slot": "TOPS", "family": "clothing", "ulpc": _ULPC_TOP.format("sleeveless/sleeveless2_vneck")},
    {"id": "shirt-12", "slot": "TOPS", "family": "clothing", "ulpc": _ULPC_TOP.format("sleeveless/sleeveless2_buttoned")},
    {"id": "shirt-13", "slot": "TOPS", "family": "clothing", "ulpc": _ULPC_TOP.format("longsleeve/longsleeve2_polo")},
    {"id": "shirt-14", "slot": "TOPS", "family": "clothing", "over": "shirt-04"},
    {"id": "shirt-15", "slot": "TOPS", "family": "clothing", "over": "shirt-07"},
    {"id": "shirt-16", "slot": "TOPS", "family": "clothing", "over": "shirt-01"},
    {"id": "shirt-17", "slot": "TOPS", "family": "clothing", "over": "shirt-01"},
    {"id": "santa-coat", "slot": "TOPS", "family": "clothing", "over": "shirt-01"},
    {"id": "christmas-sweater", "slot": "TOPS", "family": "clothing", "over": "shirt-01"},
    {"id": "skeleton-top", "slot": "TOPS", "family": "clothing", "over": "shirt-01"},
    {"id": "pumpkin-sweater", "slot": "TOPS", "family": "clothing", "over": "shirt-01"},
    {"id": "skirt-01", "slot": "LEGS", "family": "clothing", "ulpc": "legs/skirts/belle/thin", "sitting": "legs/skirts/plain/thin"},
    {"id": "skirt-02", "slot": "LEGS", "family": "clothing", "ulpc": "legs/skirts/belle/thin", "sitting": "legs/skirts/plain/thin"},
    {"id": "skirt-03", "slot": "LEGS", "family": "clothing", "ulpc": "legs/skirts/plain/thin"},
    {"id": "skeleton-pants", "slot": "LEGS", "family": "clothing", "over": "pants-03"},
    {"id": "patched-pants", "slot": "LEGS", "family": "clothing", "over": "pants-03"},
    {"id": "junina-skirt", "slot": "LEGS", "family": "clothing", "ulpc": "legs/skirts/belle/thin", "sitting": "legs/skirts/plain/thin"},
    {"id": "sneakers", "slot": "FEET", "family": "clothing", "over": "shoes"},
    {"id": "sandals", "slot": "FEET", "family": "clothing", "ulpc": "feet/sandals/thin"},
    {"id": "boots-folded", "slot": "FEET", "family": "clothing", "ulpc": "feet/boots/fold/thin"},
    {"id": "boots-rimmed", "slot": "FEET", "family": "clothing", "ulpc": "feet/boots/rimmed/thin"},
    {"id": "cap", "slot": "HATS", "family": "clothing", "covers": True},
    {"id": "beanie", "slot": "HATS", "family": "clothing", "covers": True},
    {"id": "santa-hat", "slot": "HATS", "family": "clothing", "ulpc": "hat/holiday/christmas/adult", "trim": "hat/holiday/santa/adult", "covers": True},
    {"id": "elf-hat", "slot": "HATS", "family": "clothing", "ulpc": "hat/holiday/christmas/adult", "trim": "hat/holiday/elf/adult", "covers": True},
    {"id": "reindeer", "slot": "HATS", "family": "clothing", "covers": False},
    {"id": "witch-hat", "slot": "HATS", "family": "clothing", "covers": True},
    {"id": "cat-ears", "slot": "HATS", "family": "clothing", "covers": False},
    {"id": "straw-hat", "slot": "HATS", "family": "clothing", "covers": True},
]

# As peças festivas: ficam na parte "Festivos" de cada categoria, e o "Aleatório" nunca as sorteia.
FESTIVE = [
    "santa-beard", "santa-coat", "christmas-sweater", "skeleton-top", "pumpkin-sweater", "skeleton-pants", "patched-pants",
    "junina-skirt", "santa-hat", "elf-hat", "reindeer", "witch-hat", "cat-ears", "straw-hat",
]
# Saias: só no corpo Feminino, como a barba só no Masculino.
SKIRTS = ["skirt-01", "skirt-02", "skirt-03", "junina-skirt"]

# Cores dos olhos (3 tons, do escuro para o claro). A primeira é a que vem desenhada na cabeça do LPC.
EYES = {
    "Blue": ["#18506f", "#4f8fba", "#6cdce7"],
    "Light Blue": ["#2b6f94", "#73bed3", "#c9f1f0"],
    "Green": ["#19452e", "#468232", "#a8ca58"],
    "Hazel": ["#61380f", "#ad6f1c", "#f3c35f"],
    "Brown": ["#3e1a10", "#7f4c31", "#d38b59"],
    "Dark Brown": ["#1f0f10", "#442725", "#8a5a44"],
    "Gray": ["#343043", "#6a7587", "#c7cfcc"],
    "Black": ["#0f1218", "#29253a", "#6a7587"],
    "Violet": ["#33205a", "#7a4fb0", "#d3b0ee"],
}


def ulpc_files(piece):
    """Os arquivos do LPC Universal de uma peça: {(corpo ou None, camada): [andar, parado, sentado]}. As camadas são "" (na frente),
    "_Behind" (atrás do corpo) e "trim" (a barra do gorro). Vazio para as de desenho próprio."""
    if "ulpc" not in piece:
        return {}
    bodies = ULPC_BODIES.items() if "{body}" in piece["ulpc"] else [(None, "")]

    def poses(folder, sitting=None):
        return [f"spritesheets/{(sitting or folder) if anim == 'sit' else folder}/{anim}.png" for anim in ULPC_ANIMS]

    files = {}
    for body, folder in bodies:
        base = piece["ulpc"].format(body=folder)
        files[(body, "")] = poses(f"{base}/fg" if piece.get("behind") else base, piece.get("sitting"))
        if piece.get("behind"):
            files[(body, "_Behind")] = poses(f"{base}/bg")
    if "trim" in piece:
        files[(None, "trim")] = poses(piece["trim"])
    return files


def ulpc_paths():
    """Todos os arquivos do LPC Universal que o projeto usa, sem repetir, em ordem."""
    return sorted({path for piece in EXTRA_PIECES for files in ulpc_files(piece).values() for path in files})

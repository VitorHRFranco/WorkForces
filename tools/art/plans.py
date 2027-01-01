"""As plantas do escritório (#126) e a decoração de cada uma nos três visuais. Cada combinação vira um mapa .tmj em assets/map/.

Uma planta é o que não muda com o visual: paredes, portas, mesas, sala de reunião e entrada. O visual põe pisos, móveis e enfeites.
Toda planta tem as mesas mesa-1 até mesa-N, um lounge e a sala de reunião `reuniao`, com porta e quadro. Posições em pixels do mapa;
as de um móvel são o centro da base dele.
"""
import json

from looks import FLOOR_COLS, FLOOR_ROWS, LOOKS
from source import T

BACKGROUND = "#2e2a3a"
# Os pisos dos visuais de escritório; "floor-*" são os que a pessoa escolhe (looks.build_floors).
OFFICE_ZONES = {
    "corporate": {"main": "floor-carpet-gray", "meeting": "floor-carpet-blue", "lounge": "floor-porcelain", "corridor": "floor-porcelain"},
    "studio": {"main": "floor-concrete", "meeting": "wood-light", "lounge": "wood-light", "corridor": "floor-concrete"},
}


def floor_tile(name, x, y):
    """O bloco de um piso numa casa do mapa."""
    if name.startswith("floor-"):
        return f"{name}-{y % FLOOR_ROWS * FLOOR_COLS + x % FLOOR_COLS}"
    if name.startswith("wood"):
        return f"{name}-{y % 3}"
    return name


def rectangles(cells):
    """Cobre as casas com retângulos [coluna, linha, largura, altura], sem sobrepor: trechos iguais em linhas seguidas viram um só."""
    done, growing = [], {}
    right, bottom = max(x for x, _ in cells), max(y for _, y in cells)
    for y in range(bottom + 2):
        runs, start = set(), None
        for x in range(right + 2):
            if (x, y) in cells:
                start = x if start is None else start
            elif start is not None:
                runs.add((start, x))
                start = None
        done += [[x0, top, x1 - x0, y - top] for (x0, x1), top in growing.items() if (x0, x1) not in runs]
        growing = {run: growing.get(run, y) for run in runs}
    return sorted(done, key=lambda rect: (rect[1], rect[0]))


# Onde se senta em cada sofá, pelo lado para que ele está virado: o mesmo que cada peça tem em props-atlas.ts.
SOFA_SEATS = {
    "": [(-22, 8, "down"), (22, 8, "down")],
    "-back": [(-22, -12, "up"), (22, -12, "up")],
    "-left": [(-6, -46, "left"), (-6, -20, "left")],
    "-right": [(6, -46, "right"), (6, -20, "right")],
}


class Plan:
    def __init__(self, cols, rows, spawn):
        self.cols, self.rows, self.spawn = cols, rows, spawn
        self.cells = {(x, y) for x in range(cols) for y in (0, rows - 1)} | {(x, y) for y in range(rows) for x in (0, cols - 1)}
        self.look = "cozy"
        self.zones, self.doors, self.desks, self.seats, self.props = [], [], [], [], []
        self.room = self.board = self.music = None

    # ---- a planta

    def hwall(self, x0, x1, y):
        self.cells |= {(x, y) for x in range(x0, x1 + 1)}

    def vwall(self, x, y0, y1):
        self.cells |= {(x, y) for y in range(y0, y1 + 1)}

    def door(self, col, row, name, room=None):
        self.cells -= {(col, row), (col + 1, row)}
        self.doors.append((col, row, name, room))

    def add_desks(self, corners):
        """As mesas pelo canto de cada uma, na ordem dos ids, com o assento."""
        self.desks += corners
        self.seats += [(ux + 32, uy + 70, "up") for ux, uy in corners]

    def meeting_room(self, x0, y0, x1, y1, board):
        """A sala vai até o pé da porta: quem não pode entrar para no corredor, na frente dela. `board`: o centro da base do quadro."""
        self.room, self.board = (x0, y0, x1, y1), board

    def music_area(self, x, y, width, height):
        """Onde a música do lounge toca (#125): longe das mesas e da sala de reunião, com o aparelho de som dentro."""
        self.music = (x, y, width, height)

    # ---- a decoração

    def floor(self, x0, y0, x1, y1, name, main=False):
        """Piso de um retângulo de casas; o último a cobrir uma casa vale. `main`: é a área das mesas, a do piso que a pessoa escolhe."""
        self.zones.append(((x0, y0, x1, y1), name, main))

    def zone(self, x0, y0, x1, y1, kind):
        self.floor(x0, y0, x1, y1, OFFICE_ZONES[self.look][kind])

    def whole(self, name, main=True):
        self.floor(0, 0, self.cols, self.rows, name, main)

    def furnish(self, *styles):
        """O móvel de cada mesa, alternando os estilos, com a cadeira encostada (2 px abaixo do assento)."""
        for i, (ux, uy) in enumerate(self.desks):
            self.props += [(styles[(i + i // 4) % len(styles)], ux + 32, uy + 51), ("chair-back", ux + 32, uy + 72)]

    def meeting_chairs(self, cx, y):
        """Quatro cadeiras de cada lado, encostadas no tampo: as de baixo cobrem os pés da mesa e a sombra dela."""
        spots = [cx - 58 + 36 * i for i in range(4)]
        self.props += [("chair-front", x, y - 36) for x in spots] + [("chair-back", x, y + 12) for x in spots]
        self.seats += [(x, y - 32, "down") for x in spots] + [(x, y + 10, "up") for x in spots]

    def sofa(self, x, y, side=""):
        """Um sofá de costas para uma parede. `side`: de frente, "-back" (virado para cima), "-left" ou "-right"."""
        color = {"corporate": "navy", "studio": "leather"}.get(self.look, "green")
        self.props.append(("sofa" if color == "green" and not side else f"sofa-{color}{side}", x, y))
        self.seats += [(x + dx, y + dy, way) for dx, dy, way in SOFA_SEATS[side]]

    def corner_lounge(self, right, bottom):
        """O lounge no canto de baixo, à direita: dois sofás em L, a mesinha entre eles e a luminária, ou a planta, no canto."""
        self.sofa(right - 15, bottom - 70, "-left")
        self.sofa(right - 92, bottom - 2, "-back")
        corner = {"corporate": ("tree-white", 0), "studio": ("lamp-tall", 6)}.get(self.look, ("floor-lamp", 6))
        self.props += [("music-vinyl-white" if self.look == "corporate" else "music-vinyl-wood", right - 92, bottom - 68), (corner[0], right - 16, bottom - corner[1])]

    def office(self, look):
        """O que os visuais de escritório têm igual em toda planta."""
        self.look = look
        self.whole(OFFICE_ZONES[look]["main"])
        self.furnish("desk-white-dark" if look == "corporate" else "desk-wood-dark")

    def pick(self, corporate, studio):
        return corporate if self.look == "corporate" else studio

    def boardroom(self, cx, y):
        self.props.append((self.pick("board-table-dark", "board-table-light"), cx, y + 4))
        self.meeting_chairs(cx, y)

    def windows(self, *spots):
        """Janelas na parede de cima: (centro, largura), alternando as duas vistas."""
        self.props += [(f"window-{self.pick('steel', 'black')}-{width}-{1 + i % 2}", x, 82) for i, (x, width) in enumerate(spots)]

    def cubicles(self, closed):
        """As baias: o fundo e a esquerda de cada mesa; `closed` também a direita ("last": só a segunda de cada par)."""
        for i, (ux, uy) in enumerate(self.desks):
            self.props += [("cubicle-back", ux + 55, uy + 26) if closed else ("cubicle-half", ux + 33, uy + 26), ("cubicle-side", ux - 6, uy + 66)]
            if closed == "all" or (closed == "last" and i % 2):
                self.props.append(("cubicle-side", ux + 116, uy + 66))

    # ---- o mapa

    def main_area(self):
        """As casas em que vale o piso escolhido, em retângulos."""
        top = {}
        for (x0, y0, x1, y1), _, main in self.zones:
            top |= {(x, y): main for y in range(max(1, y0), min(self.rows - 1, y1)) for x in range(max(1, x0), min(self.cols - 1, x1))}
        return rectangles({cell for cell, main in top.items() if main and cell not in self.cells})

    def layers(self, gid):
        """As camadas do piso e das paredes: a face de duas casas embaixo de cada parede, e o topo com as bordas."""
        floor = [[0] * self.cols for _ in range(self.rows)]
        walls = [[0] * self.cols for _ in range(self.rows)]
        prefix = "" if self.look == "cozy" else f"{self.look}-"
        for (x0, y0, x1, y1), name, _ in self.zones:
            for y in range(max(1, y0), min(self.rows - 1, y1)):
                for x in range(max(1, x0), min(self.cols - 1, x1)):
                    if (x, y) not in self.cells:
                        floor[y][x] = gid[floor_tile(name, x, y)]
        for x, y in self.cells:
            if y < self.rows - 1 and (x, y + 1) not in self.cells:
                # Nos visuais de escritório, a parede de fora é uma, e as de dentro, de vidro.
                side = "" if not prefix else "outer-" if y == 0 else "inner-"
                for row, part in ((y + 1, "top"), (y + 2, "bottom")):
                    walls[row][x] = gid[f"{prefix}{side}face-{part}-{x % 3}"]
        # O topo da parede segue por cima das portas, sem emenda.
        across = self.cells | {(col + i, row) for col, row, *_ in self.doors for i in (0, 1)}
        for x, y in self.cells:
            n, s, e, w = (x, y - 1) in self.cells, (x, y + 1) in self.cells, (x + 1, y) in across, (x - 1, y) in across
            if (e or w) and not (n or s):
                name = "top-h-mid" if (e and w) else ("top-h-left" if e else "top-h-right")
            elif (n or s) and not (e or w):
                name = "top-v-mid" if (n and s) else ("top-v-top" if s else "top-v-bot")
            else:
                name = "top-single"
            walls[y][x] = gid[prefix + name]
        return floor, walls

    def objects(self):
        objects = []

        def add(kind, x, y, name="", width=0, height=0, **properties):
            item = {"id": len(objects) + 1, "name": name, "type": kind, "x": x, "y": y, "width": width, "height": height, "rotation": 0, "visible": True}
            if width == 0:
                item["point"] = True
            if properties:
                item["properties"] = [{"name": key, "type": "string", "value": value} for key, value in properties.items()]
            objects.append(item)

        add("spawn", *self.spawn, "entrada")
        for i, (ux, uy) in enumerate(self.desks):
            add("desk", ux - 4, uy + 16, f"mesa-{i + 1}", 120, 88)
        for i, (ux, uy) in enumerate(self.desks):
            for dx, dy in ((78, 58), (102, 72), (78, 88)):
                add("robot", ux + dx, uy + dy, desk=f"mesa-{i + 1}")
        for x, y, direction in self.seats:
            add("seat", x, y, dir=direction)
        for sprite, x, y in self.props:
            add("prop", x, y, sprite=sprite)
        x0, y0, x1, y1 = self.room
        add("room", x0, y0, "reuniao", x1 - x0, y1 - y0, label="Sala de reunião")
        for col, row, name, room in self.doors:
            add("door", col * T, row * T, name, 2 * T, T, **({"room": room} if room else {}))
        add("board", self.board[0] - 32, self.board[1] - 42, "quadro-reuniao", 64, 42, room="reuniao")
        x, y, width, height = self.music
        add("music", x, y, "musica", width, height)
        return objects

    def tmj(self, names, tileset_size):
        """O mapa do Tiled. `names`: os blocos de assets/map/office.png, na ordem."""
        gid = {name: index + 1 for index, name in enumerate(names)}
        floor, walls = self.layers(gid)
        objects = self.objects()
        floors = {name.removeprefix("floor-").removesuffix("-0"): number for name, number in gid.items() if name.startswith("floor-") and name.endswith("-0")}
        width, height = tileset_size
        properties = {"doors": LOOKS[self.look]["door"] if self.look in LOOKS else "wood", "mainArea": self.main_area(), "floors": floors}

        def layer(layer_id, name, data, **extra):
            return {
                "id": layer_id, "name": name, "type": "tilelayer", "x": 0, "y": 0, "width": self.cols, "height": self.rows,
                "opacity": 1, "visible": True, "data": [tile for row in data for tile in row], **extra,
            }

        return {
            "type": "map", "version": "1.10", "tiledversion": "1.11.2", "orientation": "orthogonal", "renderorder": "right-down",
            "infinite": False, "width": self.cols, "height": self.rows, "tilewidth": T, "tileheight": T, "backgroundcolor": BACKGROUND,
            "nextlayerid": 4, "nextobjectid": len(objects) + 1,
            "properties": [{"name": key, "type": "string", "value": value if isinstance(value, str) else json.dumps(value, separators=(",", ":"))} for key, value in properties.items()],
            "tilesets": [{
                "firstgid": 1, "name": "lpc-office", "image": "office.png", "imagewidth": width, "imageheight": height,
                "tilewidth": T, "tileheight": T, "columns": width // T, "tilecount": (width // T) * (height // T), "margin": 0, "spacing": 0,
            }],
            "layers": [
                layer(1, "floor", floor),
                layer(2, "walls", walls, properties=[{"name": "collides", "type": "bool", "value": True}]),
                {"id": 3, "name": "objects", "type": "objectgroup", "x": 0, "y": 0, "opacity": 1, "visible": True, "draworder": "topdown", "objects": objects},
            ],
        }


# ---------------------------------------------------------------- Clássica: o salão à esquerda; à direita, o lounge e a sala de
# reunião lado a lado, com as portas para o corredor que passa embaixo deles


def classic():
    p = Plan(34, 15, (288, 284))
    p.vwall(17, 0, 9)
    p.vwall(25, 0, 9)
    p.hwall(17, 33, 9)
    p.door(22, 9, "porta-lounge")
    p.door(30, 9, "porta-reuniao", "reuniao")
    p.add_desks([(40 + 120 * i, uy) for uy in (128, 320) for i in range(4)])
    p.meeting_room(800, 0, 1056, 384, board=(1015, 82))
    p.music_area(576, 32, 224, 288)
    return p


def classic_cozy(p):
    p.whole("wood")
    p.floor(18, 0, 25, 10, "carpet")
    p.floor(26, 0, 33, 10, "tile")
    p.furnish("desk-wood", "desk-white")
    p.props += [
        ("painting-a", 133, 77), ("dashboard-wood", 372, 76), ("poster-b", 444, 76), ("painting-b", 627, 73),
        ("copier", 232, 106), ("water-cooler-front", 292, 104),
        ("plant-tree", 48, 126), ("plant-fern", 46, 276), ("plant-fern", 526, 126),
        ("bookcase", 752, 108), ("sofa", 648, 142), ("music-vinyl-wood", 648, 186), ("armchair-back", 618, 238),
        ("armchair-back", 678, 238), ("floor-lamp", 590, 136), ("plant-tree", 782, 282), ("vending-left", 785, 214),
        ("tv", 940, 81), ("whiteboard", 1015, 82), ("meeting-table", 944, 190), ("plant-fern", 846, 284), ("plant-fern", 1040, 284),
        ("painting-b", 610, 361), ("poster-a", 668, 362), ("painting-a", 866, 361), ("poster-b", 926, 364),
    ]
    p.meeting_chairs(944, 190)
    p.seats += [(626, 150, "down"), (670, 150, "down"), (618, 234, "up"), (678, 234, "up")]


def classic_office(p):
    p.zone(18, 0, 25, 9, "lounge")
    p.zone(26, 0, 33, 9, "meeting")
    p.boardroom(944, 190)
    p.sofa(630, 136)
    p.sofa(591, 232, "-right")
    p.props += [(p.pick("music-vinyl-white", "music-vinyl-wood"), 652, 190), ("tv", 940, 81), ("whiteboard", 1015, 82), ("sign-dark", 866, 366)]
    if p.look == "corporate":
        p.cubicles(False)
        p.windows((94, 92), (194, 92), (440, 60))
        p.props += [
            ("filing-3", 298, 106), ("clock", 298, 48), ("dashboard", 368, 74), ("bin", 478, 104), ("copier", 512, 106), ("water-cooler-front", 253, 104),
            ("window-steel-60-1", 616, 82), ("kitchen-white", 738, 110), ("vending-navy-left", 785, 214), ("tree-white", 780, 280), ("fern-white", 590, 280),
            ("fern-white", 846, 282), ("fern-white", 1040, 282), ("tree-white", 594, 404),
        ]
    else:
        p.windows((122, 92))
        p.props += [
            ("dashboard", 380, 76),
            ("bin", 178, 104), ("sign-light", 250, 66), ("water-cooler-front", 334, 104), ("copier", 443, 106), ("filing-2-dark", 492, 106),
            ("tree-dark", 48, 122), ("fern-dark", 46, 274), ("tree-dark", 528, 122),
            ("window-black-60-1", 616, 82), ("kitchen-dark", 738, 110), ("vending-left", 785, 214), ("tree-dark", 780, 280), ("lamp-tall", 588, 282),
            ("fern-dark", 846, 282), ("fern-dark", 1040, 282), ("tree-dark", 594, 404),
        ]


# ---------------------------------------------------------------- Compacta: 4 mesas, tudo pertinho


def compact():
    p = Plan(22, 15, (400, 400))
    p.vwall(13, 0, 8)
    p.hwall(13, 20, 8)
    p.door(15, 8, "porta-reuniao", "reuniao")
    p.add_desks([(ux, uy) for uy in (120, 304) for ux in (64, 224)])
    p.meeting_room(416, 0, 672, 352, board=(624, 82))
    p.music_area(528, 352, 144, 112)
    return p


def compact_cozy(p):
    p.whole("wood-warm")
    p.floor(14, 0, 21, 8, "tile")
    p.furnish("desk-wood", "desk-white")
    p.props += [
        ("painting-a", 120, 77), ("dashboard-wood", 204, 76), ("poster-b", 270, 76), ("copier", 332, 106), ("water-cooler-front", 384, 104),
        ("plant-tree", 50, 126), ("plant-fern", 50, 290), ("plant-fern", 380, 250),
        ("tv", 540, 81), ("whiteboard", 624, 82), ("meeting-table", 560, 172), ("plant-fern", 466, 250), ("plant-fern", 654, 250),
        ("painting-b", 582, 329), ("poster-b", 644, 332), ("floor-lamp", 656, 442), ("sofa", 614, 384), ("music-vinyl-wood", 614, 424), ("armchair-back", 552, 440),
        ("rug-plain-navy", 600, 446),
    ]
    p.meeting_chairs(560, 172)
    p.seats += [(592, 392, "down"), (636, 392, "down"), (552, 436, "up")]


def compact_office(p):
    p.zone(14, 0, 21, 8, "meeting")
    p.boardroom(560, 176)
    tone = p.pick("navy", "leather")
    p.props += [
        (f"sofa-{tone}", 614, 388), (p.pick("music-vinyl-white", "music-vinyl-wood"), 614, 428), (f"armchair-{tone}", 552, 440),
        ("tv", 540, 81), ("whiteboard", 624, 82), (f"rug-plain-{p.pick('graphite', 'rust')}", 600, 446),
    ]
    p.seats += [(592, 396, "down"), (636, 396, "down"), (552, 436, "up")]
    if p.look == "corporate":
        p.cubicles("all")
        p.windows((86, 92))
        p.props += [
            ("dashboard", 176, 76), ("copier", 242, 106), ("bin", 404, 104), ("kitchen-white", 334, 108),
            ("filing-2", 390, 268), ("tree-white", 48, 444), ("fern-white", 466, 250), ("fern-white", 654, 250),
        ]
    else:
        p.windows((100, 92))
        p.props += [
            ("dashboard", 187, 76), ("copier", 250, 106), ("water-cooler-front", 404, 104), ("kitchen-dark", 334, 108),
            ("tree-dark", 50, 122), ("fern-dark", 50, 290), ("tree-dark", 392, 262), ("fern-dark", 466, 250), ("fern-dark", 654, 250),
        ]


# ---------------------------------------------------------------- Aberta: 12 mesas num salão só, com o lounge atrás de um vão largo

# O vão do lounge, entre a parede da sala de reunião e a que sobe do fundo: a soleira cobre a troca de piso.
LOUNGE_SILL = ("threshold", 768, 512)


def open_plan():
    p = Plan(34, 21, (680, 300))
    p.vwall(24, 0, 9)
    p.vwall(24, 16, 20)
    p.hwall(24, 32, 9)
    p.door(28, 9, "porta-reuniao", "reuniao")
    p.add_desks([(ux, uy) for uy in (128, 312, 496) for ux in (56, 176, 392, 512)])
    p.meeting_room(768, 0, 1056, 384, board=(1004, 82))
    p.music_area(784, 384, 272, 256)
    return p


def open_cozy(p):
    p.whole("wood-light")
    p.floor(25, 0, 33, 9, "tile-warm")
    p.floor(24, 10, 33, 20, "rug-gray")
    p.furnish("desk-wood", "desk-white")
    p.props += [
        ("painting-a", 120, 77), ("poster-a", 212, 74), ("bookcase", 344, 108), ("dashboard-wood", 458, 76), ("poster-b", 556, 76),
        ("copier", 660, 106), ("water-cooler-front", 716, 104), ("plant-tree", 48, 126),
        ("tv", 908, 81), ("whiteboard", 1004, 82), ("meeting-table", 928, 190), ("plant-fern", 816, 284), ("plant-fern", 1040, 284),
        ("poster-a", 836, 362), ("painting-b", 992, 361), ("vending", 1040, 400),
        ("plant-tree", 742, 634), ("plant-fern", 814, 624), LOUNGE_SILL,
    ]
    p.meeting_chairs(928, 190)
    p.corner_lounge(1056, 640)


def open_office(p):
    p.zone(25, 0, 33, 9, "meeting")
    p.zone(24, 10, 33, 20, "lounge")
    p.boardroom(928, 190)
    p.corner_lounge(1056, 640)
    p.props += [("tv", 908, 81), ("whiteboard", 1004, 82), LOUNGE_SILL]
    if p.look == "corporate":
        p.cubicles("last")
        p.windows((100, 124), (240, 124), (478, 92))
        p.props += [
            ("filing-3", 344, 106), ("clock", 344, 48), ("copier", 406, 106), ("dashboard", 562, 74), ("water-cooler-front", 609, 104), ("sign-dark", 690, 66),
            ("reception-white", 698, 222), ("fern-white", 752, 128),
            ("fern-white", 816, 284), ("fern-white", 1040, 284), ("kitchen-white", 826, 400), ("fridge-front", 1008, 400), ("vending-navy", 1040, 400),
            ("tree-white", 742, 634), ("fern-white", 814, 632),
        ]
    else:
        p.windows((128, 124), (268, 124), (478, 92))
        p.props += [
            ("filing-2-dark", 354, 106), ("clock", 354, 48), ("copier", 404, 106), ("dashboard", 562, 76), ("water-cooler-front", 608, 104), ("sign-light", 690, 66),
            ("reception-wood", 698, 222), ("fern-dark", 752, 128), ("tree-dark", 50, 122),
            ("fern-dark", 816, 284), ("fern-dark", 1040, 284), ("kitchen-dark", 826, 400), ("fridge-front", 1008, 400), ("vending", 1040, 400),
            ("tree-dark", 742, 634), ("fern-dark", 814, 632),
        ]


# ---------------------------------------------------------------- Salas: 10 mesas em salas de duas, dos dois lados de um corredor

ROOM_CORNERS = [(288 * (i % 3), 416 * (i // 3)) for i in range(5)]  # o canto de cada sala


def rooms():
    p = Plan(37, 22, (880, 390))
    p.hwall(0, 36, 8)
    p.hwall(0, 18, 13)
    for x in (9, 18, 27):
        p.vwall(x, 0, 8)
    for x in (9, 18):
        p.vwall(x, 13, 21)
    for i in range(5):
        p.door(9 * (i % 3) + 4, 8 + 5 * (i // 3), f"porta-sala-{i + 1}")
    p.door(31, 8, "porta-reuniao", "reuniao")
    p.add_desks([(x + dx, top + (124 if top else 104)) for x, top in ROOM_CORNERS for dx in (44, 164)])
    p.meeting_room(864, 0, 1184, 352, board=(1100, 82))
    p.music_area(912, 496, 240, 176)
    return p


def rooms_cozy(p):
    p.whole("wood", main=False)
    for i, color in enumerate(("rug-blue", "carpet", "rug-gray", "rug-purple", "rug-navy")):
        p.floor(9 * (i % 3) + 1, 13 * (i // 3), 9 * (i % 3) + 9, 13 * (i // 3) + 8, color, main=True)
    p.floor(28, 0, 36, 8, "tile")
    p.floor(29, 16, 36, 21, "rug-red")
    p.furnish("desk-wood", "desk-white")
    for i, (x, top) in enumerate(ROOM_CORNERS):
        if top:
            p.props += [("poster-a" if i % 2 else "poster-b", x + 72, 491), ("painting-b", x + 236, 489), ("plant-fern", x + 272, 520)]
        elif i % 2:
            p.props += [("poster-a", x + 88, 74), ("painting-b", x + 216, 73), ("plant-fern", x + 272, 250)]
        else:
            # O painel de números fica na sala mais perto de onde se entra.
            p.props += [("painting-a", x + 88, 77), ("dashboard-wood" if i else "poster-b", x + 216, 76), ("plant-tree", x + 272, 250)]
    p.props += [
        ("tv", 1000, 81), ("whiteboard", 1100, 82), ("meeting-table", 1024, 176), ("plant-fern", 912, 250), ("plant-fern", 1136, 250),
        ("poster-a", 236, 330), ("bookcase", 356, 364), ("poster-b", 520, 332), ("copier", 640, 362), ("painting-b", 808, 329), ("painting-a", 940, 333),
        ("water-cooler-front", 1104, 364), ("vending", 1136, 368), ("plant-tree", 640, 500), ("plant-fern", 640, 660),
    ]
    p.meeting_chairs(1024, 176)
    p.corner_lounge(1152, 672)


def rooms_office(p):
    p.zone(1, 9, 36, 13, "corridor")
    p.zone(19, 13, 36, 21, "corridor")
    p.zone(28, 0, 36, 8, "meeting")
    p.props.append((f"rug-large-{p.pick('graphite', 'rust')}", 1040, 668))
    p.boardroom(1024, 176)
    p.corner_lounge(1152, 672)
    tone = p.pick("white", "dark")
    filing = p.pick("filing-2", "filing-2-dark")
    for i, (x, top) in enumerate(ROOM_CORNERS):
        if top:
            # A planta fica perto da porta: no fundo, ela prenderia ali quem estivesse atrás das duas mesas fechadas (#109).
            p.props += [(f"fern-{tone}", x + 272, 526), (filing, x + 136, 656), ("box", x + 50, 652)]
        else:
            p.windows((x + 98, 92))
            p.props += [("dashboard", x + 216, 74) if i == 2 or (p.look == "corporate" and i == 0) else ("whiteboard", x + 216, 82), (f"tree-{tone}", x + 272, 246), (filing, x + 58, 246)]
    p.props += [
        ("tv", 1000, 81), ("whiteboard", 1100, 82), (f"fern-{tone}", 912, 246), (f"fern-{tone}", 1136, 246),
        ("water-cooler-front", 510, 362), ("sign-dark", 604, 334), (f"kitchen-{tone}", 848, 368), ("fridge-front", 922, 368), (p.pick("vending-navy", "vending"), 954, 368),
        ("copier", 1104, 362), ("bin", 1141, 360), (p.pick("reception-white", "reception-wood"), 676, 486), (f"tree-{tone}", 640, 660),
    ]


# ----------------------------------------------------------------

# id da planta (OFFICE_PLANS do protocolo): a planta, a decoração do Acolhedor e a dos visuais de escritório.
PLANS = {
    "classic": (classic, classic_cozy, classic_office),
    "compact": (compact, compact_cozy, compact_office),
    "open": (open_plan, open_cozy, open_office),
    "rooms": (rooms, rooms_cozy, rooms_office),
}


def map_file(plan, look):
    """O nome do mapa (designFile do protocolo): a Clássica no Acolhedor é a de sempre."""
    return "office.tmj" if (plan, look) == ("classic", "cozy") else f"{plan}-{look}.tmj"


def build_maps(names, tileset_size):
    """{(planta, visual): o mapa}"""
    maps = {}
    for id, (make, cozy, office) in PLANS.items():
        for look in ("cozy", *LOOKS):
            plan = make()
            if look == "cozy":
                cozy(plan)
            else:
                plan.office(look)
                office(plan)
            maps[(id, look)] = plan.tmj(names, tileset_size)
    return maps

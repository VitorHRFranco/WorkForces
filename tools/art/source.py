"""O que os geradores de arte têm em comum: abrir um arquivo do LPC copiado em assets/lpc/ e recortar."""
import os

from PIL import Image

import catalog

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
LPC_DIR = os.path.join(REPO, "assets", "lpc")
T = 32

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

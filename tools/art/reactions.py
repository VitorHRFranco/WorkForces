#!/usr/bin/env python3
"""Baixa do Twemoji 15.1.0 os cinco emojis das reações (#59) e grava cada um no tamanho original (72x72).

Uso, na raiz do repositório (precisa de rede, Python 3.10+ e Pillow):
    python tools/art/reactions.py

O que grava: packages/client/public/sprites/reactions/<id>.png, um por reação (thumbs, heart, laugh, party, coffee).
As imagens do Twemoji são CC-BY 4.0 (crédito em assets/CREDITS.md). O script confere que cada resposta é um PNG de
72x72 e falha com uma mensagem clara se um download falhar. A redução fica para quem desenha (o mapa reduz com
suavização; o chat, pelo navegador): uma imagem de 18 px ampliada pelo zoom do mapa saía borrada.
"""
import io
import pathlib
import sys
import urllib.request

from PIL import Image

BASE = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/72x72"
# Na ordem das teclas 1 a 5.
REACTIONS = {"thumbs": "1f44d", "heart": "2764", "laugh": "1f602", "party": "1f389", "coffee": "2615"}
OUT = pathlib.Path(__file__).resolve().parents[2] / "packages" / "client" / "public" / "sprites" / "reactions"


def fetch(code: str) -> Image.Image:
    url = f"{BASE}/{code}.png"
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            data = response.read()
    except Exception as error:  # noqa: BLE001 — qualquer falha de rede vira a mesma mensagem
        sys.exit(f"não consegui baixar {url}: {error}")
    image = Image.open(io.BytesIO(data))
    if image.format != "PNG" or image.size != (72, 72):
        sys.exit(f"{url} não é um PNG de 72x72 (veio {image.format} {image.size})")
    return image.convert("RGBA")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for reaction, code in REACTIONS.items():
        fetch(code).save(OUT / f"{reaction}.png", optimize=True)
        print(f"{reaction}.png  ({code})")


if __name__ == "__main__":
    main()

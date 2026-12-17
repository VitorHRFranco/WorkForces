#!/usr/bin/env python3
"""Monta o vídeo de apresentação: cartões de título e as cenas gravadas por `pnpm demo:scenes`.

Uso: python tools/demo/make_video.py tools/demo/video.json docs/media/workforces.mp4

O roteiro é uma lista de {"card": "título", "sub": "linha menor (opcional)"} ou {"scene": "nome da cena"}. As cenas vêm
de WF_DEMO_DIR (padrão: %TEMP%/wf-demo/<cena>) e tocam com as mesmas durações do GIF (make_gif.durations).
Precisa do ffmpeg do pacote imageio-ffmpeg (pip install imageio-ffmpeg).
"""
import argparse
import json
import os
import subprocess
import tempfile

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

from make_gif import durations

SIZE = (1280, 720)
CARD_MS = 2_500
BACKGROUND = "#2b2f36"
TEXT = "#f3efe6"
SUBTEXT = "#b9c0cc"
FONTS = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "client", "public", "fonts")


def frames_dir():
    return os.environ.get("WF_DEMO_DIR") or os.path.join(tempfile.gettempdir(), "wf-demo")


def card(title, sub=None):
    """Cartão com o título centrado na fonte do app (Fredoka) e uma linha menor embaixo, se houver."""
    image = Image.new("RGB", SIZE, BACKGROUND)
    draw = ImageDraw.Draw(image)
    big = ImageFont.truetype(os.path.join(FONTS, "fredoka-600.woff2"), 64)
    small = ImageFont.truetype(os.path.join(FONTS, "fredoka-500.woff2"), 32)
    middle = SIZE[1] // 2 - (30 if sub else 0)
    draw.text((SIZE[0] // 2, middle), title, font=big, fill=TEXT, anchor="mm")
    if sub:
        draw.text((SIZE[0] // 2, middle + 70), sub, font=small, fill=SUBTEXT, anchor="mm")
    return image


def fit(frame):
    """O quadro no tamanho do vídeo, sem distorcer: sobra preenchida com o fundo dos cartões."""
    frame = frame.convert("RGB")
    if frame.size == SIZE:
        return frame
    scale = min(SIZE[0] / frame.width, SIZE[1] / frame.height)
    resized = frame.resize((round(frame.width * scale), round(frame.height * scale)), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", SIZE, BACKGROUND)
    canvas.paste(resized, ((SIZE[0] - resized.width) // 2, (SIZE[1] - resized.height) // 2))
    return canvas


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("script", help="roteiro em JSON")
    parser.add_argument("output", help="MP4 de saída")
    parser.add_argument("--fast", type=float, default=3.0, help="aceleração dos trechos marcados (como no make_gif)")
    args = parser.parse_args()
    with open(args.script, encoding="utf-8") as file:
        script = json.load(file)

    with tempfile.TemporaryDirectory() as work:
        entries = []  # (arquivo, ms)

        def add(image, ms):
            path = os.path.join(work, f"{len(entries):05d}.png")
            image.save(path)
            entries.append((path, ms))

        for part in script:
            if "card" in part:
                add(card(part["card"], part.get("sub")), CARD_MS)
                continue
            scene = os.path.join(frames_dir(), part["scene"])
            with open(os.path.join(scene, "timing.json"), encoding="utf-8") as file:
                timing = json.load(file)
            # A pausa do fim da cena é para o GIF recomeçar; no vídeo, o próximo cartão já faz esse papel.
            timing[-1] = {**timing[-1], "ms": min(timing[-1]["ms"], 800)}
            for entry, ms in zip(timing, durations(timing, 1.0, args.fast)):
                add(fit(Image.open(os.path.join(scene, entry["file"]))), ms)

        listing = os.path.join(work, "list.txt")
        with open(listing, "w", encoding="utf-8") as file:
            for path, ms in entries:
                file.write(f"file '{path.replace(os.sep, '/')}'\nduration {ms / 1000:.3f}\n")
            file.write(f"file '{entries[-1][0].replace(os.sep, '/')}'\n")  # o concat ignora a duração do último sem isso
        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
        subprocess.run(
            [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listing,
             "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "28", "-movflags", "+faststart", args.output],
            check=True,
        )
    total = sum(ms for _, ms in entries) / 1000
    print(f"{args.output}: {total:.0f} s, {os.path.getsize(args.output) // 1024} KB")


if __name__ == "__main__":
    main()

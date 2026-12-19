#!/usr/bin/env python3
"""Monta o banner do README: o escritório desfocado no fundo e o logo com o nome na frente.

Uso: python tools/demo/make_banner.py docs/media/banner.webp --at 62 --preview packages/site/public/media/preview.jpg

O fundo é um quadro (--at, em segundos) da gravação contínua do OBS, recortado na parte do escritório, sem os botões do app.
Com --preview, grava também a imagem que o WhatsApp, o Discord e outros mostram no link do site: o meio do banner em JPG.
"""
import argparse
import io
import os
import subprocess

import imageio_ffmpeg
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

from cut_session import demo_dir, load_cuts

SIZE = (2400, 960)
# O pedaço da gravação (1920 × 1080) que vira o fundo, na mesma proporção do banner.
CROP = (34, 238, 1634, 878)
# O tamanho que as prévias de link pedem (Open Graph).
PREVIEW = (1200, 630)
CLIENT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "client", "public")
NIGHT = (31, 28, 42)
CREAM = "#f3efe6"
LOGO = 5 * 48
GAP = 54


def frame(video, at):
    shot = subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-ss", str(at), "-i", video, "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "-"],
        check=True, capture_output=True,
    )
    return Image.open(io.BytesIO(shot.stdout)).convert("RGB")


def rounded(size, radius):
    big = Image.new("L", (size[0] * 2, size[1] * 2))
    ImageDraw.Draw(big).rounded_rectangle((0, 0, big.width - 1, big.height - 1), radius * 2, fill=255)
    return big.resize(size, Image.Resampling.LANCZOS)


def banner(shot, blur):
    image = shot.crop(CROP).resize(SIZE, Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(blur))
    # Escurece o meio mais que as bordas: o nome lê bem e o escritório continua reconhecível.
    shade = Image.new("L", SIZE, 45)
    ImageDraw.Draw(shade).ellipse((300, 250, SIZE[0] - 300, SIZE[1] - 250), fill=200)
    image.paste(NIGHT, mask=shade.filter(ImageFilter.GaussianBlur(120)))

    front = Image.new("RGBA", SIZE)
    logo = Image.open(os.path.join(CLIENT, "brand", "logo-48.png")).convert("RGBA").resize((LOGO, LOGO), Image.Resampling.NEAREST)
    font = ImageFont.truetype(os.path.join(CLIENT, "fonts", "fredoka-600.woff2"), 240)
    left, top, right, bottom = font.getbbox("WorkForces")
    x = (SIZE[0] - LOGO - GAP - (right - left)) // 2
    front.paste(logo, (x, (SIZE[1] - LOGO) // 2))
    ImageDraw.Draw(front).text((x + LOGO + GAP - left, (SIZE[1] - top - bottom) // 2), "WorkForces", font=font, fill=CREAM)

    shadow = ImageChops.offset(front.getchannel("A"), 0, 12).filter(ImageFilter.GaussianBlur(20)).point(lambda a: a * 0.65)
    image.paste((12, 10, 18), mask=shadow)
    image.paste(front, mask=front)
    image.putalpha(rounded(SIZE, 48))
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("output", help="imagem de saída (.webp)")
    parser.add_argument("--at", type=float, required=True, help="segundo da gravação que vira o fundo")
    parser.add_argument("--blur", type=float, default=7, help="desfoque do fundo, em px do banner")
    parser.add_argument("--preview", help="imagem da prévia do link (.jpg), opcional")
    args = parser.parse_args()
    video = load_cuts(os.path.join(demo_dir(), "session"))["video"]
    image = banner(frame(video, args.at), args.blur)
    image.save(args.output, quality=90, method=6)
    if args.preview:
        width = round(SIZE[1] * PREVIEW[0] / PREVIEW[1])
        left = (SIZE[0] - width) // 2
        # O corte tira os cantos arredondados, que no JPG ficariam com fundo.
        image.convert("RGB").crop((left, 0, left + width, SIZE[1])).resize(PREVIEW, Image.Resampling.LANCZOS).save(args.preview, quality=88, optimize=True)
        print(f"{args.preview}: {os.path.getsize(args.preview) // 1024} KB")
    print(f"{args.output}: {os.path.getsize(args.output) // 1024} KB")


if __name__ == "__main__":
    main()

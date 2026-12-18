#!/usr/bin/env python3
"""Monta um vídeo a partir da gravação contínua do OBS: cartões de título e trechos das cenas, em 1080p e com o som do app.

Uso:
  python tools/demo/make_video.py tools/demo/video.json docs/media/workforces.mp4

O roteiro é uma lista de:
  {"card": "título", "sub": "linha menor (opcional)", "ms": 2500 (opcional)}
  {"scene": "nome", "from": ms desde o começo da cena (opcional), "len": ms de cena (opcional), "fast": aceleração (opcional)}

As cenas e os trechos marcados (caminhada, espera) vêm do cortes.json que o roteiro do OBS grava em WF_DEMO_DIR/session
(padrão: %TEMP%/wf-demo). Os trechos marcados tocam --fast vezes mais rápido, com o som junto; o resto toca em tempo real.
Uma cena com "fast" toca inteira nessa velocidade. Precisa do ffmpeg do pacote imageio-ffmpeg (pip install imageio-ffmpeg).
"""
import argparse
import json
import os
import subprocess
import tempfile

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

from cut_session import load_cuts, video_ms

SIZE = (1920, 1080)
FPS = 30
CARD_MS = 2_500
CARD_WIDTH = 1500  # largura máxima do texto: sobra margem dos dois lados
CARD_GAP = 44
FADE_S = 0.25
# O formato vai fixo: sem sample_fmts, o silêncio dos cartões (anullsrc) puxa o áudio inteiro para 8 bits, que chia e ronca.
AUDIO = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
# Entrada e saída curtas em cada trecho, para o corte não estalar.
AUDIO_FADE_S = 0.01
BACKGROUND = "#2b2f36"
TEXT = "#f3efe6"
SUBTEXT = "#b9c0cc"
FONTS = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "client", "public", "fonts")


def demo_dir():
    return os.environ.get("WF_DEMO_DIR") or os.path.join(tempfile.gettempdir(), "wf-demo")


def balanced(text, font, width):
    """O texto em uma linha, se couber em `width`; senão em duas, no espaço que deixa as duas mais parecidas."""
    if font.getlength(text) <= width:
        return text
    words = text.split()
    breaks = [(" ".join(words[:i]), " ".join(words[i:])) for i in range(1, len(words))]
    return "\n".join(min(breaks, key=lambda lines: max(map(font.getlength, lines))))


def card(title, sub=None):
    """Cartão com o título na fonte do app (Fredoka) e uma linha menor embaixo, se houver: o conjunto fica no meio da tela."""
    image = Image.new("RGB", SIZE, BACKGROUND)
    draw = ImageDraw.Draw(image)
    big = ImageFont.truetype(os.path.join(FONTS, "fredoka-600.woff2"), 96)
    small = ImageFont.truetype(os.path.join(FONTS, "fredoka-500.woff2"), 48)
    parts = [(balanced(title, big, CARD_WIDTH), big, TEXT)]
    if sub:
        parts.append((balanced(sub, small, CARD_WIDTH), small, SUBTEXT))
    boxes = [draw.multiline_textbbox((0, 0), text, font=font, anchor="ma", align="center", spacing=14) for text, font, _ in parts]
    y = (SIZE[1] - sum(box[3] - box[1] for box in boxes) - CARD_GAP * (len(parts) - 1)) / 2
    for (text, font, color), box in zip(parts, boxes):
        draw.multiline_text((SIZE[0] / 2, y - box[1]), text, font=font, fill=color, anchor="ma", align="center", spacing=14)
        y += box[3] - box[1] + CARD_GAP
    return image


def pieces(scene, marks, start=None, length=None, fast=3.0, whole=None):
    """
    Os pedaços de uma cena em [(de, até, velocidade)], em ms do vídeo do OBS: os trechos marcados ficam com `fast`, o resto
    com 1. Com `whole`, a cena inteira toca nessa velocidade.
    """
    begin = scene["from"] + (start or 0)
    end = min(scene["to"], begin + length) if length else scene["to"]
    if whole:
        return [(begin, end, whole)]
    cuts = sorted({begin, end, *(m["from"] for m in marks if begin < m["from"] < end), *(m["to"] for m in marks if begin < m["to"] < end)})
    result = []
    for a, b in zip(cuts, cuts[1:]):
        marked = any(m["from"] <= a and b <= m["to"] for m in marks)
        speed = fast if marked else 1.0
        if result and result[-1][2] == speed:
            result[-1] = (result[-1][0], b, speed)
        else:
            result.append((a, b, speed))
    return result


def atempo(speed):
    """O atempo aceita de 0,5 a 2: acima disso, em cadeia."""
    steps = []
    while speed > 2.0:
        steps.append("atempo=2.0")
        speed /= 2.0
    steps.append(f"atempo={speed:.4f}")
    return ",".join(steps)


def music(path, volume, total, inputs):
    """A faixa de música por baixo do som do app, com entrada e saída suaves; acrescenta as entradas dela em `inputs`."""
    length, cross = video_ms(path) / 1000, 3.0
    copies, covered = 1, length
    while covered < total:
        copies += 1
        covered += length - cross
    first = inputs.count("-i")
    graph, last = [], f"{first}:a"
    for k in range(copies):
        inputs += ["-i", path]
        if k:
            graph.append(f"[{last}][{first + k}:a]acrossfade=d={cross}[m{k}]")
            last = f"m{k}"
    graph.append(f"[{last}]{AUDIO},atrim=0:{total:.3f},volume={volume},afade=in:st=0:d=1,afade=out:st={max(0, total - 3):.3f}:d=3[music]")
    graph.append("[app][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.9:level=0[a]")
    return ";\n".join(graph)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("script", help="roteiro em JSON")
    parser.add_argument("output", help="MP4 de saída")
    parser.add_argument("--fast", type=float, default=3.0, help="aceleração dos trechos marcados (caminhada, espera)")
    parser.add_argument("--crf", type=int, default=18, help="qualidade do x264 (menor = melhor)")
    parser.add_argument("--music", help="música de fundo (não vai para o repositório); repete com transição se for mais curta")
    parser.add_argument("--music-volume", type=float, default=0.55, help="volume da música por baixo dos sons do app")
    args = parser.parse_args()

    with open(args.script, encoding="utf-8") as file:
        script = json.load(file)
    cortes = load_cuts(os.path.join(demo_dir(), "session"))
    video = cortes["video"]
    scenes = {scene["name"]: scene for scene in cortes["scenes"]}
    marks = cortes.get("marks", [])

    total = 0.0  # duração do vídeo, em s
    with tempfile.TemporaryDirectory() as tmp:
        inputs, filters, labels = [], [], []
        for item in script:
            n = len(labels)
            if "card" in item:
                path = os.path.join(tmp, f"card{n}.png")
                card(item["card"], item.get("sub")).save(path)
                seconds = item.get("ms", CARD_MS) / 1000
                total += seconds
                inputs += ["-loop", "1", "-framerate", str(FPS), "-t", f"{seconds:.3f}", "-i", path]
                inputs += ["-f", "lavfi", "-t", f"{seconds:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
                vi, ai = inputs.count("-i") - 2, inputs.count("-i") - 1
                filters.append(f"[{vi}:v]format=yuv420p,setsar=1,fade=in:st=0:d={FADE_S},fade=out:st={seconds - FADE_S:.3f}:d={FADE_S}[v{n}]")
                filters.append(f"[{ai}:a]{AUDIO}[a{n}]")
                labels.append(n)
                continue
            scene = scenes[item["scene"]]
            for begin, end, speed in pieces(scene, marks, item.get("from"), item.get("len"), args.fast, item.get("fast")):
                n = len(labels)
                inputs += ["-ss", f"{begin / 1000:.3f}", "-to", f"{end / 1000:.3f}", "-i", video]
                i = inputs.count("-i") - 1
                filters.append(f"[{i}:v]setpts=(PTS-STARTPTS)/{speed},fps={FPS},scale={SIZE[0]}:{SIZE[1]}:flags=lanczos,format=yuv420p,setsar=1[v{n}]")
                seconds = (end - begin) / 1000 / speed
                total += seconds
                fades = f"afade=in:st=0:d={AUDIO_FADE_S},afade=out:st={max(0, seconds - AUDIO_FADE_S):.3f}:d={AUDIO_FADE_S}"
                filters.append(f"[{i}:a]{AUDIO},asetpts=PTS-STARTPTS,{atempo(speed)},{fades}[a{n}]")
                labels.append(n)
        joined = "".join(f"[v{n}][a{n}]" for n in labels)
        filters.append(f"{joined}concat=n={len(labels)}:v=1:a=1[v][{'app' if args.music else 'a'}]")
        if args.music:
            filters.append(music(args.music, args.music_volume, total, inputs))
        graph = os.path.join(tmp, "graph.txt")
        with open(graph, "w", encoding="utf-8") as file:
            file.write(";\n".join(filters))
        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
        subprocess.run(
            [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", *inputs, "-/filter_complex", graph,
             "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "slow", "-crf", str(args.crf), "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", args.output],
            check=True,
        )
    print(f"{args.output}: {os.path.getsize(args.output) // 1024} KB")


if __name__ == "__main__":
    main()

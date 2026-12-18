#!/usr/bin/env python3
"""Monta o vídeo de apresentação de ~15 s com o Remotion (tools/demo/promo), a partir da gravação contínua do OBS.

Uso: python tools/demo/make_promo.py docs/media/workforces-15s.mp4 --music <faixa.mp3>

Corta as tomadas de promo/clips.json (segundos no vídeo do OBS: conferir a cada gravação nova), copia a música, as fontes
e o logo para promo/public (fora do git) e renderiza. Antes, uma vez: `npm install` em tools/demo/promo.
"""
import argparse
import json
import os
import shutil
import subprocess

import imageio_ffmpeg

from cut_session import demo_dir

HERE = os.path.dirname(os.path.abspath(__file__))
PROMO = os.path.join(HERE, "promo")
CLIENT = os.path.join(HERE, "..", "..", "packages", "client", "public")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("output", help="MP4 de saída")
    parser.add_argument("--music", required=True, help="música (fica fora do repositório)")
    parser.add_argument("--prepare", action="store_true", help="só prepara promo/public, sem renderizar")
    args = parser.parse_args()
    public = os.path.join(PROMO, "public")
    os.makedirs(public, exist_ok=True)
    with open(os.path.join(demo_dir(), "session", "cortes.json"), encoding="utf-8") as file:
        video = json.load(file)["video"]
    with open(os.path.join(PROMO, "clips.json"), encoding="utf-8") as file:
        clips = json.load(file)
    for name, (start, seconds) in clips.items():
        # Um pouco além da tomada: as transições usam o fim dela.
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-ss", str(start), "-t", str(seconds + 0.6), "-i", video,
                        "-r", "30", "-c:v", "libx264", "-crf", "10", "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                        os.path.join(public, f"{name}.mp4")], check=True)
    shutil.copy(args.music, os.path.join(public, "music.mp3"))
    for path in ("fonts/fredoka-600.woff2", "fonts/fredoka-500.woff2", "fonts/patrick-hand-400.woff2", "brand/logo.svg"):
        shutil.copy(os.path.join(CLIENT, path), public)
    if args.prepare:
        return
    cli = os.path.join(PROMO, "node_modules", "@remotion", "cli", "remotion-cli.js")
    subprocess.run(["node", cli, "render", "src/index.ts", "Promo", os.path.abspath(args.output), "--crf=19", "--pixel-format=yuv420p", "--color-space=bt709", "--log=error"], cwd=PROMO, check=True)
    print(f"{args.output}: {os.path.getsize(args.output) // 1024} KB")


if __name__ == "__main__":
    main()

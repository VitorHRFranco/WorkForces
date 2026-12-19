#!/usr/bin/env python3
"""Corta da gravação do OBS os vídeos curtos do site (#53): as cenas dos GIFs em MP4, sem som, com a capa de cada um.

Uso: WF_DEMO_DIR=<pasta da gravação> python tools/demo/make_clips.py

Grava em packages/site/public/media: <cena>.mp4, <cena>.webp (a capa) e office.webp (o escritório do topo da página).
"""
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

import imageio_ffmpeg

from cut_session import demo_dir, load_cuts
from make_gifs import SCENES
from make_video import pieces

MEDIA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "packages", "site", "public", "media")
WIDTH = 1280
# O último quadro fica parado um pouco antes de o vídeo recomeçar.
HOLD_S = 1.5
# A capa é o fim da cena, quando o que ela mostra já aconteceu; nestas o painel já fechou no fim, e ela sai do meio (0 a 1).
COVER_AT = {"customize": 0.55, "my-agents": 0.6, "rename": 0.5}
# O quadro do topo da página: duas pessoas e três agentes nas mesas, sem nenhum painel aberto. O recorte tira os botões.
OFFICE_AT_S = 62
OFFICE_CROP = "1600:640:34:60"


def run(*args):
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", *args], check=True)


def clip(video, scene, marks):
    parts = pieces(scene, marks)
    graph = [f"[0:v]trim={a / 1000:.3f}:{b / 1000:.3f},setpts=(PTS-STARTPTS)/{speed}[p{i}]" for i, (a, b, speed) in enumerate(parts)]
    graph.append("".join(f"[p{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=0,fps=30,scale={WIDTH}:-2:flags=lanczos,tpad=stop_mode=clone:stop_duration={HOLD_S}[v]")
    out = os.path.join(MEDIA, scene["name"] + ".mp4")
    run("-i", video, "-filter_complex", ";".join(graph), "-map", "[v]", "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out)
    seconds = sum((b - a) / 1000 / speed for a, b, speed in parts)
    run("-ss", f"{seconds * COVER_AT.get(scene['name'], 1):.2f}", "-i", out, "-frames:v", "1", "-c:v", "libwebp", "-quality", "82", out[:-4] + ".webp")
    print(f"{scene['name']}: {os.path.getsize(out) // 1024} KB")


def main():
    cuts = load_cuts(os.path.join(demo_dir(), "session"))
    os.makedirs(MEDIA, exist_ok=True)
    scenes = [scene for scene in cuts["scenes"] if scene["name"] in SCENES]
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(lambda scene: clip(cuts["video"], scene, cuts["marks"]), scenes))
    run("-ss", str(OFFICE_AT_S), "-i", cuts["video"], "-frames:v", "1", "-vf", f"crop={OFFICE_CROP}", "-c:v", "libwebp", "-quality", "90", os.path.join(MEDIA, "office.webp"))


if __name__ == "__main__":
    main()

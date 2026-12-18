#!/usr/bin/env python3
"""Corta a gravação contínua (packages/e2e/demo/session.capture.ts) numa pasta de quadros por trecho, que o make_gif.py e
o make_video.py usam.

Uso: python tools/demo/cut_session.py [--pad 300]

Lê <WF_DEMO_DIR>/session/cortes.json (padrão: %TEMP%/wf-demo). Se ele aponta um vídeo (o do OBS), tira os quadros de cada
trecho pelo ffmpeg a 30 fps; senão, usa os quadros do screencast (session/timing.json). Cada trecho vira
<WF_DEMO_DIR>/<trecho>/ com os PNG e um timing.json com as marcas de caminhada e espera do roteiro.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

import imageio_ffmpeg

FPS = 30
# A pausa do último quadro, antes de o GIF recomeçar.
LAST_MS = 2_500
# O fim de cada trecho sai um pouco antes: o roteiro já emenda a ação seguinte, e ela não pode aparecer no último quadro.
TAIL_MS = 150


def demo_dir():
    return os.environ.get("WF_DEMO_DIR") or os.path.join(tempfile.gettempdir(), "wf-demo")


def mark_at(marks, ms):
    for mark in marks:
        if mark["from"] <= ms < mark.get("to", float("inf")):
            return mark["kind"]
    return None


def from_video(video, scene, marks, out, pad):
    start = max(0, scene["from"] - pad)
    end = scene["to"]
    subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-ss", f"{start / 1000:.3f}", "-to", f"{end / 1000:.3f}",
         "-i", video, "-vf", f"fps={FPS}", os.path.join(out, "%04d.png")],
        check=True,
    )
    files = sorted(name for name in os.listdir(out) if name.endswith(".png"))
    step = 1000 / FPS
    return [{"file": name, "ms": round(step), "mark": mark_at(marks, start + i * step)} for i, name in enumerate(files)]


def from_frames(session, scene, marks, out, pad):
    with open(os.path.join(session, "timing.json"), encoding="utf-8") as file:
        timing = json.load(file)
    timing_out, at = [], 0
    for entry in timing:
        if scene["from"] - pad <= at <= scene["to"]:
            shutil.copy(os.path.join(session, entry["file"]), os.path.join(out, entry["file"]))
            timing_out.append({"file": entry["file"], "ms": entry["ms"], "mark": mark_at(marks, at)})
        at += entry["ms"]
    return timing_out


def video_ms(video):
    """A duração do vídeo, em ms, pelo que o ffmpeg diz dele."""
    probe = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-i", video], capture_output=True, text=True)
    found = re.search(r"Duration: (\d+):(\d+):(\d+\.\d+)", probe.stderr)
    if not found:
        sys.exit(f"não consegui ler a duração de {video}")
    hours, minutes, seconds = found.groups()
    return (int(hours) * 3600 + int(minutes) * 60 + float(seconds)) * 1000


def rescale(cuts, factor):
    """
    O OBS perde quadros com a máquina carregada e o vídeo fica mais curto que o tempo do roteiro: os cortes encolhem na
    mesma proporção (medida no fim, onde o roteiro parou a gravação).
    """
    if abs(factor - 1) < 0.002:
        return
    print(f"o vídeo tem {factor:.4f} do tempo do roteiro: cortes ajustados")
    for item in [*cuts["scenes"], *cuts["marks"]]:
        for key in ("from", "to"):
            if key in item:
                item[key] = round(item[key] * factor)


def anchor(cuts):
    """
    Corrige os cortes por pontos conferidos no vídeo: "anchors": [[ms do roteiro, ms do vídeo], ...], à mão no cortes.json.
    O OBS pode travar de uma vez só (e não aos poucos, como o rescale supõe): aí só os pontos dão o tempo certo.
    """
    points = cuts["anchors"]

    def at(ms):
        for (a, va), (b, vb) in zip(points, points[1:]):
            if ms <= b:
                return round(va + (ms - a) * (vb - va) / (b - a))
        return round(points[-1][1] + ms - points[-1][0])

    for item in [*cuts["scenes"], *cuts["marks"]]:
        for key in ("from", "to"):
            if key in item:
                item[key] = at(item[key])


def load_cuts(session):
    """O cortes.json da gravação, já no tempo do vídeo. Todo montador lê os cortes por aqui."""
    with open(os.path.join(session, "cortes.json"), encoding="utf-8") as file:
        cuts = json.load(file)
    if cuts.get("anchors"):
        anchor(cuts)
    elif cuts.get("video") and cuts.get("stopAt"):
        rescale(cuts, video_ms(cuts["video"]) / cuts["stopAt"])
    for scene in cuts["scenes"]:
        scene["to"] -= TAIL_MS
    return cuts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pad", type=int, default=300, help="ms a mais antes de cada trecho")
    args = parser.parse_args()
    base = demo_dir()
    session = os.path.join(base, "session")
    cuts = load_cuts(session)
    for scene in cuts["scenes"]:
        out = os.path.join(base, scene["name"])
        shutil.rmtree(out, ignore_errors=True)
        os.makedirs(out)
        if cuts.get("video"):
            timing = from_video(cuts["video"], scene, cuts["marks"], out, args.pad)
        else:
            timing = from_frames(session, scene, cuts["marks"], out, args.pad)
        if timing:
            timing[-1]["ms"] = LAST_MS
        with open(os.path.join(out, "timing.json"), "w", encoding="utf-8") as file:
            json.dump(timing, file)
        print(f'{scene["name"]}: {len(timing)} quadros, {sum(t["ms"] for t in timing) / 1000:.1f} s')


if __name__ == "__main__":
    main()

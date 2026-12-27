"""Prepara um som de interface (#65): corta o silêncio, faz fade de 10 ms nas pontas, normaliza a -16 LUFS e grava .ogg
mono a 44,1 kHz. Na porta, um passa-baixa suave dá o clima lo-fi.

Uso:
    python tools/sound/prepare.py ENTRADA SAIDA [--max 1.2] [--lowpass 3500] [--end 0.55] [--fade-out 0.06] [--gain -4]

--end corta o original nesse ponto (em segundos, antes de tudo): tira uma cauda que não serve, como o chiado da porta.
--gain muda o volume depois da normalização (em dB): o "tum" de abrir fica 4 dB abaixo dos outros, para ser suave.

Os sons de fora são da Kenney, sob CC0 (assets/CREDITS.md), baixados do OpenGameArt:
- door.ogg: doorOpen_1.ogg do RPG Sound Pack (opengameart.org/content/50-rpg-sound-effects), com --end 0.55 --fade-out 0.06
  --lowpass 3500 (fica só a abertura da madeira, sem o chiado do fim);
- bloop.ogg: drop_004.ogg do Interface Sounds (opengameart.org/content/interface-sounds).

O ffmpeg vem de --ffmpeg, da variável FFMPEG ou do pacote pip imageio-ffmpeg (pip install imageio-ffmpeg).
"""

import argparse
import os
import re
import subprocess
import sys

FADE = 0.010  # s
LUFS = -16


def ffmpeg_path(explicit: str | None) -> str:
    if explicit:
        return explicit
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg não encontrado: use --ffmpeg, FFMPEG ou pip install imageio-ffmpeg")


def duration(ffmpeg: str, path: str) -> float:
    out = subprocess.run([ffmpeg, "-hide_banner", "-i", path, "-f", "null", "-"], capture_output=True, text=True).stderr
    times = re.findall(r"time=(\d+):(\d+):([\d.]+)", out)
    if not times:
        sys.exit(f"não consegui ler a duração de {path}")
    h, m, s = times[-1]
    return int(h) * 3600 + int(m) * 60 + float(s)


def prepare(ffmpeg: str, src: str, dst: str, max_s: float, lowpass: int | None, end: float | None = None, fade_out: float = FADE, gain: float = 0.0) -> float:
    trimmed = dst + ".tmp.wav"
    # 1. corta o silêncio das duas pontas (o do fim, invertendo) e limita a duração
    cut = (f"atrim=end={end}," if end else "") + "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse"
    subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-af", cut, "-t", str(max_s), "-ac", "1", "-ar", "44100", trimmed], check=True)
    length = duration(ffmpeg, trimmed)
    # 2. passa-baixa (opcional), fades nas pontas e normalização
    filters = []
    if lowpass:
        filters.append(f"lowpass=f={lowpass}")
    filters.append(f"afade=t=in:d={FADE}")
    filters.append(f"afade=t=out:st={max(length - fade_out, 0):.3f}:d={fade_out}")
    filters.append(f"loudnorm=I={LUFS}:TP=-1.5:LRA=11")
    if gain:
        filters.append(f"volume={gain}dB")
    subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", trimmed, "-af", ",".join(filters), "-ac", "1", "-ar", "44100", "-c:a", "libvorbis", "-q:a", "5", dst],
        check=True,
    )
    os.remove(trimmed)
    return duration(ffmpeg, dst)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("src")
    parser.add_argument("dst")
    parser.add_argument("--max", type=float, default=1.2, help="duração máxima em segundos (porta 1,2; menus 0,3)")
    parser.add_argument("--lowpass", type=int, default=None, help="frequência do passa-baixa em Hz (só na porta)")
    parser.add_argument("--end", type=float, default=None, help="corta o original neste ponto, em segundos")
    parser.add_argument("--fade-out", type=float, default=FADE, help="duração do fade final, em segundos (padrão 0,01)")
    parser.add_argument("--gain", type=float, default=0.0, help="ganho depois da normalização, em dB (o tum: -4)")
    parser.add_argument("--ffmpeg", default=None)
    args = parser.parse_args()
    length = prepare(ffmpeg_path(args.ffmpeg), args.src, args.dst, args.max, args.lowpass, args.end, args.fade_out, args.gain)
    print(f"{args.dst}: {length:.2f} s")


if __name__ == "__main__":
    main()

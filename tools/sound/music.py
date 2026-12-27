"""Prepara as músicas do lounge (#125): corta o silêncio das pontas, faz fade nelas, iguala o volume a -20 LUFS e grava Opus
estéreo de 64 kbps em packages/client/public/music/. Escreve também packages/protocol/src/lounge-tracks.ts, a lista na ordem
em que elas tocam, com a duração de cada uma.

Uso:
    python tools/sound/music.py PASTA [--ffmpeg CAMINHO]

PASTA é onde estão os mp3 originais, dentro de subpastas ou não. Vêm da "Lo-Fi and Chill (Collection)", de HoliznaCC0, no
OpenGameArt (o endereço e a licença, CC0, estão em assets/CREDITS.md, e a licença foi conferida também na página de cada faixa
no Free Music Archive). O ffmpeg vem de onde prepare.py o procura.
"""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

from prepare import ffmpeg_path

ROOT = Path(__file__).resolve().parents[2]
MUSIC = ROOT / "packages" / "client" / "public" / "music"
LIST = ROOT / "packages" / "protocol" / "src" / "lounge-tracks.ts"

LUFS, PEAK = -20, -2
FADE_IN, FADE_OUT = 0.5, 3.0  # s
ARTIST = "HoliznaCC0"
# Na ordem em que tocam: o nome do arquivo no app e o título.
TRACKS = {
    "windows-down": "Windows Down",
    "2-hour-delay": "2 Hour Delay",
    "morning-coffee": "Morning Coffee",
    "creature-comforts": "Creature Comforts",
    "something-in-the-air": "Something In the Air",
    "glad-to-be-stuck-inside": "Glad To Be Stuck Inside",
}


def run(ffmpeg: str, *args: str) -> str:
    done = subprocess.run([ffmpeg, "-hide_banner", "-nostats", "-y", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if done.returncode:
        sys.exit(done.stderr[-800:])
    return done.stderr


def seconds(ffmpeg: str, path: Path) -> float:
    done = subprocess.run([ffmpeg, "-hide_banner", "-i", str(path), "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    hours, minutes, rest = re.findall(r"time=(\d+):(\d+):([\d.]+)", done.stderr)[-1]
    return int(hours) * 3600 + int(minutes) * 60 + float(rest)


def prepare(ffmpeg: str, source: Path, target: Path) -> float:
    """Grava a faixa pronta e devolve a duração dela."""
    wav = target.with_suffix(".tmp.wav")
    ends = "silenceremove=start_periods=1:start_threshold=-50dB"
    run(ffmpeg, "-i", str(source), "-map", "0:a", "-af", f"{ends},areverse,{ends},areverse", "-ac", "2", "-ar", "48000", str(wav))
    length = seconds(ffmpeg, wav)
    fades = f"afade=t=in:d={FADE_IN},afade=t=out:st={length - FADE_OUT:.3f}:d={FADE_OUT}"
    # Duas passadas: a primeira mede, e a segunda só muda o volume, sem comprimir a música.
    norm = f"loudnorm=I={LUFS}:TP={PEAK}:LRA=20"
    seen = json.loads(re.findall(r"\{[^{}]*\}", run(ffmpeg, "-i", str(wav), "-af", f"{fades},{norm}:print_format=json", "-f", "null", "-"))[-1])
    exact = (
        f"{norm}:measured_I={seen['input_i']}:measured_TP={seen['input_tp']}:measured_LRA={seen['input_lra']}"
        f":measured_thresh={seen['input_thresh']}:offset={seen['target_offset']}:linear=true"
    )
    run(ffmpeg, "-i", str(wav), "-map_metadata", "-1", "-af", f"{fades},{exact}", "-ar", "48000", "-c:a", "libopus", "-b:a", "64k", "-fflags", "+bitexact", str(target))
    wav.unlink()
    return seconds(ffmpeg, target)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", type=Path)
    parser.add_argument("--ffmpeg")
    args = parser.parse_args()
    ffmpeg = ffmpeg_path(args.ffmpeg)
    MUSIC.mkdir(parents=True, exist_ok=True)
    lines = []
    for name, title in TRACKS.items():
        found = sorted(args.source.rglob(f"*{ARTIST} - {title}.mp3"))
        if not found:
            sys.exit(f"não achei {title} em {args.source}")
        length = prepare(ffmpeg, found[0], MUSIC / f"{name}.ogg")
        lines.append(f'  {{ id: "{name}", title: "{title}", artist: "{ARTIST}", seconds: {length:.2f} }},\n')
        print(f"{title:26} {int(length // 60)}:{int(length % 60):02}  {(MUSIC / f'{name}.ogg').stat().st_size / 1e6:.2f} MB", flush=True)
    LIST.write_text(
        "// Gerado por tools/sound/music.py: não edite à mão.\n\n"
        "/** Uma música do lounge (#125): `id` é o nome do arquivo em public/music/. */\n"
        "export interface LoungeTrack {\n  id: string;\n  title: string;\n  artist: string;\n  seconds: number;\n}\n\n"
        "/** Na ordem em que tocam; depois da última, volta a primeira. */\n"
        f"export const LOUNGE_TRACKS: readonly LoungeTrack[] = [\n{''.join(lines)}];\n",
        encoding="utf-8",
        newline="\n",
    )


if __name__ == "__main__":
    main()

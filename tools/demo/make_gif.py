#!/usr/bin/env python3
"""Monta o GIF do README a partir dos quadros gravados por `pnpm demo` (packages/e2e/demo/readme.capture.ts).

Uso: python tools/demo/make_gif.py <pasta dos quadros> docs/media/<cena>.gif [--width 960] [--fast 3]

Os quadros marcados no timing.json ("mark": "walk" ou "wait") tocam --fast vezes mais rápido: a caminhada e a espera do
agente passam depressa, e o resto fica em tempo real.
"""
import argparse
import json
import os

from PIL import Image

# Paleta única para todos os quadros: sem ela, cada quadro escolhe cores diferentes e a imagem pisca.
PALETTE_SAMPLES = 12
COLORS = 255


# Abaixo disso os navegadores tocam o quadro devagar (100 ms).
MIN_MS = 20


def durations(timing, speed, fast):
    """Duração de cada quadro no GIF, em ms (múltiplos de 10, como o GIF guarda). O último é a pausa do fim e não muda."""
    last = len(timing) - 1
    result = []
    for i, entry in enumerate(timing):
        ms = entry["ms"]
        if i != last:
            ms = ms / speed / (fast if entry.get("mark") else 1)
        result.append(max(MIN_MS, round(ms / 10) * 10))
    return result


def thin(durations_ms, min_ms):
    """Junta quadros curtos ao anterior até cada um durar `min_ms`: menos quadros, mesmo tempo. Devolve (índice, ms)."""
    kept = []
    for i, ms in enumerate(durations_ms):
        if kept and kept[-1][1] < min_ms and i != len(durations_ms) - 1:
            kept[-1] = (kept[-1][0], kept[-1][1] + ms)
        else:
            kept.append((i, ms))
    return kept


def build_palette(frames):
    """Paleta tirada de quadros espalhados pela gravação inteira."""
    step = max(1, len(frames) // PALETTE_SAMPLES)
    samples = frames[::step]
    width, height = samples[0].size
    sheet = Image.new("RGB", (width, height * len(samples)))
    for i, frame in enumerate(samples):
        sheet.paste(frame, (0, i * height))
    return sheet.quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("frames", help="pasta com os PNG e o timing.json")
    parser.add_argument("output", help="GIF de saída")
    parser.add_argument(
        "--scale",
        type=float,
        default=float(os.environ.get("WF_GIF_SCALE") or "1.0"),
        help="escala dos quadros (1 = tamanho da janela gravada); o padrão vem da variável WF_GIF_SCALE, se existir",
    )
    parser.add_argument(
        "--speed",
        type=float,
        default=float(os.environ.get("WF_GIF_SPEED") or "1.0"),
        help="velocidade da reprodução (1 = tempo real; a pausa do último quadro não muda); o padrão vem da variável WF_GIF_SPEED, se existir",
    )
    parser.add_argument("--width", type=int, default=0, help="largura final em px (0 = a da gravação vezes --scale)")
    parser.add_argument("--fast", type=float, default=1.0, help="quanto mais rápido tocam os trechos marcados (caminhada, espera)")
    parser.add_argument("--max-fps", type=float, default=20.0, help="quadros por segundo no máximo (o app grava uns 45)")
    args = parser.parse_args()

    with open(os.path.join(args.frames, "timing.json"), encoding="utf-8") as file:
        timing = json.load(file)
    kept = thin(durations(timing, args.speed, args.fast), round(1000 / args.max_fps))
    frames = []
    for entry in (timing[i] for i, _ in kept):
        frame = Image.open(os.path.join(args.frames, entry["file"])).convert("RGB")
        if args.scale != 1.0:
            frame = frame.resize((round(frame.width * args.scale), round(frame.height * args.scale)), Image.Resampling.NEAREST)
        if args.width and frame.width != args.width:
            frame = frame.resize((args.width, round(frame.height * args.width / frame.width)), Image.Resampling.LANCZOS)
        frames.append(frame)
    palette = build_palette(frames)
    indexed = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    indexed[0].save(args.output, save_all=True, append_images=indexed[1:], duration=[ms for _, ms in kept], loop=0, optimize=True, disposal=1)
    print(f"{args.output}: {len(indexed)} quadros, {os.path.getsize(args.output) // 1024} KB")


if __name__ == "__main__":
    main()

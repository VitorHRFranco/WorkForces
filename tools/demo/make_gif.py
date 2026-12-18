#!/usr/bin/env python3
"""Monta o GIF do README a partir dos quadros gravados por `pnpm demo` (packages/e2e/demo/readme.capture.ts).

Uso: python tools/demo/make_gif.py <pasta dos quadros> docs/media/<cena>.gif [--width 960] [--fast 3]

Os quadros marcados no timing.json ("mark": "walk" ou "wait") tocam --fast vezes mais rápido: a caminhada e a espera do
agente passam depressa, e o resto fica em tempo real.
"""
import argparse
import json
import os

import numpy as np
from PIL import Image

# Paleta única para todos os quadros: sem ela, cada quadro escolhe cores diferentes e a imagem pisca.
PALETTE_SAMPLES = 12
COLORS = 255
# Vagas da paleta para as cores de pouca área, e a distância (em RGB) a partir da qual uma cor conta como perdida.
RARE_COLORS = 72
RARE_DISTANCE = 24


# Abaixo disso os navegadores tocam o quadro devagar (100 ms).
MIN_MS = 20
# Quanto um quadro pode mudar (soma das diferenças numa miniatura em cinza) e ainda contar como parado.
STILL_DIFF = 80


def play_times(timing, speed, fast):
    """Quanto cada quadro dura na reprodução, em ms (sem arredondar). O último é a pausa do fim e não muda."""
    last = len(timing) - 1
    return [entry["ms"] if i == last else entry["ms"] / speed / (fast if entry.get("mark") else 1) for i, entry in enumerate(timing)]


def trim_holds(times, still, max_hold):
    """Encurta as paradas: num trecho sem movimento, o que passa de `max_hold` ms some. O último quadro não muda."""
    result, held = [], 0.0
    for i, ms in enumerate(times):
        if i == len(times) - 1 or not still[i]:
            held = 0.0
            result.append(ms)
            continue
        keep = max(0.0, min(ms, max_hold - held))
        held += ms
        result.append(keep)
    return result


def resample(times, fps):
    """
    Amostra a linha do tempo em passos fixos de 1000/fps ms e devolve [(índice do quadro, ms)]: o mesmo ritmo do começo
    ao fim, sem o erro de arredondar cada quadro. As durações são múltiplos de 10 (como o GIF guarda), com o resto passado
    adiante. O último quadro (a pausa do fim) entra com a duração dele.
    """
    step = 1000 / fps
    last = len(times) - 1
    starts, at = [], 0.0
    for ms in times[:last]:
        starts.append(at)
        at += ms
    total = at
    picks, frame, n = [], 0, 0
    while n * step < total - 1e-6:
        tick = n * step + 1e-6
        while frame + 1 < last and starts[frame + 1] <= tick:
            frame += 1
        if picks and picks[-1][0] == frame:
            picks[-1][1] += step
        else:
            picks.append([frame, step])
        n += 1
    kept, carry = [], 0.0
    for index, ms in picks:
        exact = ms + carry
        rounded = max(MIN_MS, round(exact / 10) * 10)
        carry = exact - rounded
        kept.append((index, rounded))
    kept.append((last, max(MIN_MS, round(times[last] / 10) * 10)))
    return kept


def stillness(paths):
    """Para cada quadro, se ele é quase igual ao anterior (miniatura em cinza)."""
    from PIL import ImageChops, ImageStat

    still, prev = [], None
    for path in paths:
        small = Image.open(path).convert("L").resize((320, 180))
        still.append(prev is not None and ImageStat.Stat(ImageChops.difference(small, prev)).sum[0] < STILL_DIFF)
        prev = small
    return still


def build_palette(frames):
    """Paleta tirada de quadros espalhados pela gravação inteira."""
    step = max(1, len(frames) // PALETTE_SAMPLES)
    samples = frames[::step]
    width, height = samples[0].size
    sheet = Image.new("RGB", (width, height * len(samples)))
    for i, frame in enumerate(samples):
        sheet.paste(frame, (0, i * height))
    main_colors = sheet.quantize(colors=COLORS - RARE_COLORS, method=Image.Quantize.MEDIANCUT)
    # O corte pela mediana segue a área: um botão ou uma camiseta pequena perde a cor. As que saíram longe ganham vaga.
    pixels = np.asarray(sheet, dtype=np.int32)
    off = ((pixels - np.asarray(main_colors.convert("RGB"), dtype=np.int32)) ** 2).sum(axis=2) > RARE_DISTANCE**2
    colors = main_colors.getpalette()[: (COLORS - RARE_COLORS) * 3]
    if off.any():
        rare = Image.fromarray(np.unique(pixels[off], axis=0).astype(np.uint8)[None])
        colors += rare.quantize(colors=RARE_COLORS, method=Image.Quantize.MEDIANCUT).getpalette()[: RARE_COLORS * 3]
    palette = Image.new("P", (1, 1))
    palette.putpalette(colors)
    return palette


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
    parser.add_argument("--max-fps", type=float, default=15.0, help="quadros por segundo do GIF, em passos iguais")
    parser.add_argument("--max-hold", type=float, default=1200.0, help="ms no máximo de tela parada no meio do GIF (0 = não encurta)")
    args = parser.parse_args()

    with open(os.path.join(args.frames, "timing.json"), encoding="utf-8") as file:
        timing = json.load(file)
    times = play_times(timing, args.speed, args.fast)
    if args.max_hold > 0:
        times = trim_holds(times, stillness([os.path.join(args.frames, entry["file"]) for entry in timing]), args.max_hold)
    kept = resample(times, args.max_fps)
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

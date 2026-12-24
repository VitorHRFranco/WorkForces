"""Gera a batida na porta (#123): três toques secos na madeira, sintetizados aqui (sem arquivo de terceiros).

Uso:
    python tools/sound/knock.py SAIDA.wav
    python tools/sound/prepare.py SAIDA.wav packages/client/public/sounds/knock.ogg --max 0.8

Cada toque soma os modos de uma folha de madeira (graves que duram um pouco, médios que somem logo) e um estalo de
ruído de 3 ms, o nó do dedo. Os três têm força e altura um pouco diferentes, para não soar como máquina.
"""

import argparse
import math
import random
import struct
import wave

RATE = 44_100
LENGTH = 0.62  # segundos
# Quando cada toque começa, a força e a altura.
HITS = [(0.0, 0.85, 1.0), (0.17, 0.8, 1.03), (0.34, 1.0, 0.98)]
# Frequência (Hz), nível e constante de tempo de cada modo da madeira.
MODES = [(165.0, 1.0, 0.045), (310.0, 0.7, 0.03), (540.0, 0.4, 0.018), (980.0, 0.2, 0.009)]
CLICK = 0.35
CLICK_DECAY = 0.003
ATTACK = 0.0015
FADE = 0.05


def samples() -> list[float]:
    noise = random.Random(123)  # sempre o mesmo arquivo
    out = [0.0] * int(RATE * LENGTH)
    for start, force, pitch in HITS:
        first = int(start * RATE)
        for n in range(first, len(out)):
            t = (n - first) / RATE
            wood = sum(level * math.exp(-t / decay) * math.sin(2 * math.pi * freq * pitch * t) for freq, level, decay in MODES)
            click = CLICK * math.exp(-t / CLICK_DECAY) * noise.uniform(-1, 1)
            out[n] += force * min(t / ATTACK, 1.0) * (wood + click)
    for n in range(len(out)):
        left = LENGTH - n / RATE
        if left < FADE:
            out[n] *= left / FADE
    peak = max(abs(x) for x in out)
    return [0.8 * x / peak for x in out]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("dst")
    args = parser.parse_args()
    with wave.open(args.dst, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(b"".join(struct.pack("<h", round(x * 32767)) for x in samples()))


if __name__ == "__main__":
    main()

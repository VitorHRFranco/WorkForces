"""Gera o "tum" de abrir e fechar (#65): um toque curto e suave, sintetizado aqui (sem arquivo de terceiros).

Uso:
    python tools/sound/tum.py SAIDA.wav
    python tools/sound/prepare.py SAIDA.wav packages/client/public/sounds/open.ogg --max 0.3 --gain -4

Uma senoide que desce de 480 Hz a 300 Hz nos primeiros 25 ms (o "t" do "tum"), com o segundo harmônico baixo,
e por baixo um baque grave e curto (180 a 120 Hz, some em uns 25 ms) que dá o impacto de apertar um botão sem
alongar o som. Ataque de 4 ms (nada de clique) e decaimento exponencial: uns 130 ms ao todo. O fechar é este
mesmo som tocado mais baixo pelo app.
"""

import argparse
import math
import struct
import wave

RATE = 44_100
LENGTH = 0.13  # segundos
F_START = 480.0  # Hz
F_END = 300.0
SWEEP = 0.025  # segundos da descida do tom
ATTACK = 0.004
DECAY = 0.03  # constante de tempo do decaimento
HARMONIC = 0.25  # nível do segundo harmônico
BODY = 1.0  # nível do baque grave
BODY_START = 180.0  # Hz
BODY_END = 120.0
BODY_DECAY = 0.025
FADE = 0.015  # fade final


def samples() -> list[float]:
    out: list[float] = []
    phase = 0.0
    body_phase = 0.0
    total = int(RATE * LENGTH)
    for n in range(total):
        t = n / RATE
        # Descida exponencial do tom, depois fica em F_END.
        k = min(t / SWEEP, 1.0)
        freq = F_START * (F_END / F_START) ** k
        phase += 2 * math.pi * freq / RATE
        # Ataque e fade final valem para as duas partes; cada uma decai no seu tempo.
        shape = 1.0
        if t < ATTACK:
            shape *= 0.5 - 0.5 * math.cos(math.pi * t / ATTACK)
        left = LENGTH - t
        if left < FADE:
            shape *= left / FADE
        env = shape * math.exp(-t / DECAY)
        harmonic = HARMONIC * math.exp(-t / (DECAY / 2)) * math.sin(2 * phase)
        body_phase += 2 * math.pi * (BODY_START * (BODY_END / BODY_START) ** k) / RATE
        body = BODY * math.exp(-t / BODY_DECAY) * math.sin(body_phase)
        out.append(env * (math.sin(phase) + harmonic) + shape * body)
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

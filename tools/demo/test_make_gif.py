"""Testes do make_gif.py: `python -m pytest tools/demo`."""
from make_gif import durations


def frames(*marks, ms=100):
    return [{"file": f"{i}.png", "ms": ms, "mark": mark} for i, mark in enumerate(marks)]


def test_fast_marks_only():
    # Só a caminhada e a espera aceleram; o último quadro é a pausa do fim e fica como foi gravado.
    assert durations(frames("walk", None, "wait", None), speed=1.0, fast=2.0) == [50, 100, 50, 100]


def test_min_duration():
    # Abaixo de 20 ms os navegadores tocam o quadro devagar (100 ms): nenhum fica abaixo disso.
    assert durations(frames("walk", "walk", None, ms=30), speed=1.0, fast=3.0) == [20, 20, 30]


def test_old_timing_without_mark():
    assert durations([{"file": "a.png", "ms": 100}, {"file": "b.png", "ms": 3000}], speed=2.0, fast=3.0) == [50, 3000]

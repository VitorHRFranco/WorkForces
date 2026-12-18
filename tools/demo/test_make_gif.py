from PIL import Image

from make_gif import build_palette, play_times, resample, trim_holds


def frames(*marks, ms=100):
    return [{"file": f"{i}.png", "ms": ms, "mark": mark} for i, mark in enumerate(marks)] + [{"file": "end.png", "ms": 2500}]


def test_fast_marks_only():
    assert play_times(frames("walk", None), speed=1.0, fast=2.0) == [50, 100, 2500]


def test_resample_keeps_real_time_at_30fps_source():
    # 30 quadros de 33,3 ms (1 s de gravação) a 15 fps: 15 quadros de uns 67 ms, somando 1 s, e não 0,9 s.
    times = [1000 / 30] * 30 + [2500]
    kept = resample(times, 15)
    assert sum(ms for _, ms in kept[:-1]) == 1000
    assert {ms for _, ms in kept[:-1]} <= {60, 70}
    assert kept[-1] == (30, 2500)


def test_resample_merges_long_frames():
    assert resample([400, 100, 3000], 10) == [(0, 400), (1, 100), (2, 3000)]


def test_trim_holds_cuts_only_the_excess_of_a_still_stretch():
    still = [False, True, True, True, True, False, True]
    assert trim_holds([100] * 6 + [2500], still, max_hold=250) == [100, 100, 100, 50, 0, 100, 2500]


def test_old_timing_without_mark():
    assert play_times([{"file": "a.png", "ms": 100}, {"file": "b.png", "ms": 3000}], speed=2.0, fast=3.0) == [50, 3000]


def test_small_areas_keep_their_color():
    # Um degradê marrom enche o quadro; a camiseta vermelha é pequena e não pode virar marrom.
    frame = Image.new("RGB", (640, 360))
    frame.putdata([(100 + x % 80, 60 + y % 60, 30 + (x + y) % 40) for y in range(360) for x in range(640)])
    frame.paste((220, 40, 60), (300, 170, 312, 182))
    shown = frame.quantize(palette=build_palette([frame]), dither=Image.Dither.NONE).convert("RGB").getpixel((306, 176))
    assert all(abs(a - b) <= 8 for a, b in zip(shown, (220, 40, 60)))

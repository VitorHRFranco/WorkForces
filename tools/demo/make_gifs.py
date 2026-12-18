#!/usr/bin/env python3
"""Corta a gravação e monta todos os GIFs do README em docs/media (`pnpm demo:gifs`, depois do `pnpm demo`)."""
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

from cut_session import demo_dir

HERE = os.path.dirname(os.path.abspath(__file__))
MEDIA = os.path.join(HERE, "..", "..", "docs", "media")
SCENES = ["join", "customize", "call-agent", "my-agents", "rename", "watch-colleague", "chat"]


def gif(scene):
    subprocess.run(
        [sys.executable, os.path.join(HERE, "make_gif.py"), os.path.join(demo_dir(), scene), os.path.join(MEDIA, f"{scene}.gif"), "--width", "960", "--fast", "3"],
        check=True,
    )


if __name__ == "__main__":
    subprocess.run([sys.executable, os.path.join(HERE, "cut_session.py")], check=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(gif, SCENES))

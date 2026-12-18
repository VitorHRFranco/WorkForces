import json
import os

from PIL import Image, ImageChops

from make_video import BACKGROUND, CARD_WIDTH, SIZE, card


def test_every_card_fits_and_is_centered():
    with open(os.path.join(os.path.dirname(__file__), "video.json"), encoding="utf-8") as file:
        cards = [item for item in json.load(file) if "card" in item]
    for item in cards:
        left, top, right, bottom = ImageChops.difference(card(item["card"], item.get("sub")), Image.new("RGB", SIZE, BACKGROUND)).getbbox()
        assert right - left <= CARD_WIDTH + 10, item["card"]
        assert abs(left - (SIZE[0] - right)) <= 12, item["card"]
        assert abs(top - (SIZE[1] - bottom)) <= 12, item["card"]

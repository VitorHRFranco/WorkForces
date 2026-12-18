from cut_session import anchor


def test_anchors_shift_only_after_the_freeze():
    # O vídeo travou entre 10 s e 20 s do roteiro e perdeu 8 s: antes disso nada muda, depois tudo anda 8 s.
    cuts = {
        "anchors": [[0, 0], [10_000, 10_000], [20_000, 12_000], [60_000, 52_000]],
        "scenes": [{"name": "a", "from": 1_000, "to": 9_000}, {"name": "b", "from": 30_000, "to": 61_000}],
        "marks": [{"kind": "wait", "from": 15_000}],
    }
    anchor(cuts)
    assert [(s["from"], s["to"]) for s in cuts["scenes"]] == [(1_000, 9_000), (22_000, 53_000)]
    assert cuts["marks"] == [{"kind": "wait", "from": 11_000}]

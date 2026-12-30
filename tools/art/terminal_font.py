#!/usr/bin/env python3
"""Recorta as fontes do terminal do painel (#170) para packages/client/public/fonts/, a partir dos arquivos oficiais.

Uso, na raiz do repositório (precisa de rede, Python 3.10+, fonttools e brotli):
    python tools/art/terminal_font.py [pasta com os dois .zip já baixados]

O que grava:
- jetbrains-mono-400.woff2 e jetbrains-mono-700.woff2: a JetBrains Mono inteira, sem as ligaduras, que no desenho comum
  juntariam letras que o agente escreveu separadas;
- workforces-symbols.woff2: só os símbolos que as IAs desenham e a JetBrains Mono não tem, recortados da JuliaMono, que tem a
  mesma largura de letra. A licença reserva o nome JuliaMono, então o recorte tem nome próprio;
- OFL-JuliaMono.txt: a licença dela, como veio.

As duas são SIL Open Font License 1.1. Os arquivos baixados são conferidos pelo SHA-256 antes de abrir. Quem confere o
resultado (cada símbolo, a largura e o tamanho dos arquivos) é packages/client/test/terminal-font.test.ts.
"""
import hashlib
import io
import sys
import unicodedata
import urllib.request
import zipfile
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

OUT = Path(__file__).resolve().parents[2] / "packages" / "client" / "public" / "fonts"
JETBRAINS = (
    "https://github.com/JetBrains/JetBrainsMono/releases/download/v2.304/JetBrainsMono-2.304.zip",
    "6f6376c6ed2960ea8a963cd7387ec9d76e3f629125bc33d1fdcd7eb7012f7bbf",
)
JULIA = (
    "https://github.com/cormullion/juliamono/releases/download/v0.63.2/JuliaMono-ttf.zip",
    "bc7140ccf1cbd84ee66a4c00a41628ee0a531a241e521773bad25a10c5066795",
)
SYMBOLS_NAME = "WorkForces Symbols"
# Largura da letra em relação ao tamanho, a mesma nas duas fontes.
CELL = 0.6
# Setas, sinais técnicos, caixas, blocos, formas e braille, inteiros.
BLOCKS = [(0x2190, 0x21FF), (0x2300, 0x23FF), (0x2500, 0x25FF), (0x2800, 0x28FF), (0x2B00, 0x2B11)]
# Dos blocos de símbolos variados, só estrelas e asteriscos, marcas de certo e errado, barras e os avulsos que as IAs usam.
PIECES = [(0x2713, 0x2718), (0x2722, 0x274B), (0x2758, 0x275A), (0x2794, 0x27AF)]
SINGLE = "★☆☐☑☒⚒⚙⚠※∴⧉⟳⟲"
# Os que são um desenho solto, e não uma linha que se emenda na célula vizinha: na JuliaMono eles são menores e mais baixos que
# os da JetBrains Mono, e o ⏺ do Claude Code viraria um pontinho. Aqui ficam do tamanho e na altura dos dela.
MARKS = [(0x23F4, 0x23FA), (0x25D0, 0x25D7), (0x2722, 0x274B), (0x2713, 0x2718), (0x27A4, 0x27A4)]
MARKS_SINGLE = "★☆☐☑☒⚒⚙※⧉"
# Em relação ao tamanho da letra: a largura e a altura do desenho, e o meio da letra "●" da JetBrains Mono.
MARK_WIDTH, MARK_HEIGHT, MIDDLE = 0.58, 0.6, 0.36


def download(source: tuple[str, str], folder: Path | None) -> zipfile.ZipFile:
    url, expected = source
    name = url.rsplit("/", 1)[1]
    if folder is not None:
        data = (folder / name).read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=120) as response:
            data = response.read()
    found = hashlib.sha256(data).hexdigest()
    if found != expected:
        sys.exit(f"{name}: o conteúdo não é o esperado (SHA-256 {found})")
    return zipfile.ZipFile(io.BytesIO(data))


def subset(font: TTFont, codes: set[int], hinting: bool = True) -> None:
    options = Options()
    options.hinting = hinting
    # Sem tabelas de troca nem de ajuste entre letras: numa grade, cada letra fica sozinha.
    options.layout_features = []
    options.drop_tables += ["GSUB", "GPOS", "GDEF", "STAT", "DSIG"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=codes)
    subsetter.subset(font)


def only_cells(font: TTFont, codes: set[int]) -> set[int]:
    """Os caracteres com a largura de uma célula (ou nenhuma, os acentos que se somam à letra)."""
    cmap, widths, em = font.getBestCmap(), font["hmtx"], font["head"].unitsPerEm
    return {code for code in codes if code in cmap and widths[cmap[code]][0] in (0, round(CELL * em))}


def fit_marks(font: TTFont) -> None:
    glyphs, table, widths, em = font.getGlyphSet(), font["glyf"], font["hmtx"], font["head"].unitsPerEm
    cmap = font.getBestCmap()
    codes = {code for first, last in MARKS for code in range(first, last + 1)} | {ord(char) for char in MARKS_SINGLE}
    drawn = {}
    for name in {cmap[code] for code in codes if code in cmap}:
        bounds = BoundsPen(glyphs)
        glyphs[name].draw(bounds)
        left, bottom, right, top = bounds.bounds
        scale = max(1, min(MARK_WIDTH * em / (right - left), MARK_HEIGHT * em / (top - bottom)))
        move = (CELL * em / 2 - scale * (left + right) / 2, MIDDLE * em - scale * (bottom + top) / 2)
        shape = DecomposingRecordingPen(glyphs)
        glyphs[name].draw(shape)
        pen = TTGlyphPen(None)
        shape.replay(TransformPen(pen, (scale, 0, 0, scale, *move)))
        drawn[name] = pen.glyph()
    for name, glyph in drawn.items():
        table[name] = glyph
        glyph.recalcBounds(table)
        widths[name] = (widths[name][0], glyph.xMin)


def rename(font: TTFont, name: str) -> None:
    table = font["name"]
    # Fica o crédito e a licença; os nomes viram o do recorte.
    table.names = [record for record in table.names if record.nameID in (0, 5, 8, 9, 11, 12, 13, 14)]
    for name_id, text in ((1, name), (2, "Regular"), (3, f"{name};{table.getDebugName(5)}"), (4, name), (6, name.replace(" ", "") + "-Regular")):
        table.setName(text, name_id, 3, 1, 0x409)


def save(font: TTFont, name: str) -> None:
    font.flavor = "woff2"
    font.save(OUT / name)
    print(f"{name}: {len(font.getBestCmap())} caracteres, {(OUT / name).stat().st_size // 1024} KB")


def main() -> None:
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    text_zip = download(JETBRAINS, folder)
    covered: set[int] | None = None
    for weight, style in (("400", "Regular"), ("700", "Bold")):
        font = TTFont(io.BytesIO(text_zip.read(f"fonts/ttf/JetBrainsMono-{style}.ttf")), recalcTimestamp=False)
        height = (font["hhea"].ascent, font["hhea"].descent, font["head"].unitsPerEm)
        subset(font, only_cells(font, set(font.getBestCmap())))
        codes = set(font.getBestCmap())
        covered = codes if covered is None else covered & codes
        save(font, f"jetbrains-mono-{weight}.woff2")

    symbols_zip = download(JULIA, folder)
    font = TTFont(io.BytesIO(symbols_zip.read("JuliaMono-Regular.ttf")), recalcTimestamp=False)
    wanted = {code for first, last in BLOCKS + PIECES for code in range(first, last + 1)} | {ord(char) for char in SINGLE}
    # Os de duas células são emojis: ficam com a fonte colorida do sistema.
    wanted = {code for code in wanted if unicodedata.east_asian_width(chr(code)) not in "WF"}
    subset(font, only_cells(font, wanted - covered), hinting=False)
    fit_marks(font)
    # A mesma altura da outra: uma linha com símbolo não fica maior que as demais.
    ascent, descent, em = height
    scale = font["head"].unitsPerEm / em
    for table, up, down in (("hhea", "ascent", "descent"), ("OS/2", "sTypoAscender", "sTypoDescender")):
        setattr(font[table], up, round(ascent * scale))
        setattr(font[table], down, round(descent * scale))
    font["hhea"].lineGap = font["OS/2"].sTypoLineGap = 0
    font["OS/2"].usWinAscent, font["OS/2"].usWinDescent = round(ascent * scale), round(-descent * scale)
    rename(font, SYMBOLS_NAME)
    save(font, "workforces-symbols.woff2")
    (OUT / "OFL-JuliaMono.txt").write_bytes(symbols_zip.read("LICENSE").replace(b"\r\n", b"\n"))


if __name__ == "__main__":
    main()

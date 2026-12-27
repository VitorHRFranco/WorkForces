#!/usr/bin/env python3
"""Copia da coleção LPC Universal, no commit fixado, as peças do personagem que o projeto usa para assets/ulpc/.

Uso, na raiz do repositório (precisa de rede e Python 3.10+):
    python tools/art/vendor_ulpc.py

O que grava em assets/ulpc/ (a pasta é refeita do zero):
- os arquivos de catalog.ulpc_paths(), sem modificação, no mesmo caminho da origem;
- CREDITS.csv: as linhas do CREDITS.csv da coleção que falam desses arquivos, com autores, licenças e origem;
- ORIGEM.md.

Só entra peça com OGA-BY ou CC0, a licença que o resto da arte do app já usa: o script falha se uma delas não tiver.
"""
import csv
import io
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import catalog  # noqa: E402
from vendor_lpc import ROOT, VendorError, fetch, fetch_all  # noqa: E402

RAW = f"https://raw.githubusercontent.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator/{catalog.ULPC_COMMIT}/"
OUT = os.path.join(ROOT, "assets", "ulpc")
ALLOWED = re.compile(r"\b(OGA-BY 3\.0|CC0)")

ORIGIN = f"""# Origem dos arquivos do LPC Universal

- Repositório: https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator
- Commit: `{catalog.ULPC_COMMIT}`
- Copiados por `tools/art/vendor_ulpc.py`.

Os arquivos estão sem modificação, no mesmo caminho do repositório de origem. Cada um tem mais de uma licença, à escolha de
quem usa; aqui valem a OGA-BY 3.0 (https://static.opengameart.org/OGA-BY-3.0.txt) ou a CC0. `CREDITS.csv` tem os autores, as
licenças e a origem de cada arquivo, como estão na coleção, e o resumo está em `assets/CREDITS.md`.

Do repositório vieram só estas imagens e os créditos delas, nenhum código.
"""


def credit_lines(text, paths):
    """O cabeçalho e as linhas do CREDITS.csv desses arquivos, com o texto como está na origem. Falha se faltar um arquivo ou se a
    licença não servir."""
    wanted = {path.removeprefix("spritesheets/") for path in paths}
    lines = text.splitlines(keepends=True)
    kept = [lines[0]]
    for line in lines[1:]:
        row = next(csv.reader(io.StringIO(line), skipinitialspace=True), None)
        if not row or row[0] not in wanted:
            continue
        if not ALLOWED.search(row[3]):
            raise VendorError(f"{row[0]}: a licença não serve ({row[3].strip()})")
        wanted.discard(row[0])
        kept.append(line)
    if wanted:
        raise VendorError(f"sem crédito no CREDITS.csv: {', '.join(sorted(wanted))}")
    return "".join(kept)


def main():
    paths = catalog.ulpc_paths()
    credits = credit_lines(fetch("CREDITS.csv", raw=RAW).decode("utf-8"), paths)
    data = fetch_all(paths, raw=RAW)
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    for path, body in data.items():
        target = os.path.join(OUT, *path.split("/"))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "wb") as out:
            out.write(body)
    for name, text in (("CREDITS.csv", credits), ("ORIGEM.md", ORIGIN)):
        with open(os.path.join(OUT, name), "w", encoding="utf-8", newline="") as out:
            out.write(text)
    print(f"{len(paths)} arquivos copiados para assets/ulpc ({sum(map(len, data.values())) / 1_000_000:.1f} MB)")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        main()
    except VendorError as error:
        print(f"vendor_ulpc: {error}", file=sys.stderr)
        sys.exit(1)

import { appearanceKey, type Appearance } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { composeFrame, layersOf, type Rgba } from "../game/compose";
import { partLoader } from "../game/part-loader";
import { ThumbCache, cropRgba, minSideOf, regionBox, squareCrop, thumbVariant, type ThumbKind } from "./thumbs";

/**
 * As miniaturas já montadas, por aparência da variante e peça. Arrastar a "Outra cor" troca a aparência dezenas de vezes: o
 * limite segura a memória, e só a aba aberta monta miniaturas. null = a peça não tem pixel nesse quadro.
 */
const cache = new ThumbCache<string | null>(200);

function toDataUrl(image: Rgba): string {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  const data = context.createImageData(image.width, image.height);
  data.data.set(image.data);
  context.putImageData(data, 0, 0);
  return canvas.toDataURL("image/png");
}

/** A miniatura da peça na personagem atual (spec 10): `data:` URL, ou null enquanto monta ou se a peça não aparece de frente. */
export function useThumb(look: Appearance, kind: ThumbKind, value: string | null): string | null {
  const variant = thumbVariant(look, kind, value);
  const key = `${appearanceKey(variant)}|${kind}`;
  // Guarda a chave junto: uma miniatura de outra peça (a opção foi reaproveitada) nunca aparece, nem por um quadro.
  const [state, setState] = useState<{ key: string; url: string | null }>(() => ({ key, url: cache.get(key) ?? null }));

  useEffect(() => {
    const hit = cache.get(key);
    if (hit !== undefined) {
      // O mesmo estado quando nada mudou (o caso de montar já com a miniatura no cache): sem um desenho a mais.
      setState((previous) => (previous.key === key && previous.url === hit ? previous : { key, url: hit }));
      return;
    }
    let alive = true;
    const files = [...new Set(layersOf(variant).map((layer) => layer.file))];
    Promise.all(files.map(async (file) => [file, await partLoader.load(file)] as const)).then(
      (entries) => {
        if (!alive) return; // já trocou de peça ou de cor: não compõe uma miniatura que ninguém vai ver
        const images = new Map(entries);
        const frame = composeFrame(variant, (file) => images.get(file)!);
        const box = regionBox(kind, frame.layers);
        const out = box ? toDataUrl(cropRgba(frame.image, squareCrop(box, minSideOf(kind)))) : null;
        cache.set(key, out);
        setState({ key, url: out });
      },
      (error: unknown) => console.warn("não consegui montar a miniatura", error),
    );
    return () => {
      alive = false;
    };
  }, [key]);

  return state.key === key ? state.url : (cache.get(key) ?? null);
}

import type { NewsRelease } from "@workforces/protocol";

/** As abas de uma versão (#154): as coisas novas, e as melhorias e correções. */
export type NewsKind = "items" | "fixes";

/** As abas que a versão tem: a que ficaria vazia não aparece. */
export function kindsOf(release: NewsRelease): NewsKind[] {
  return (["items", "fixes"] as const).filter((kind) => release[kind].length > 0);
}

/** A aba aberta na versão: a que a pessoa escolheu, se houver nela. */
export function kindFor(release: NewsRelease, wanted: NewsKind): NewsKind {
  const kinds = kindsOf(release);
  return kinds.includes(wanted) ? wanted : kinds[0]!;
}

/** Para onde a tecla leva nos botões das versões, um embaixo do outro: as setas dão a volta; null para as outras teclas. */
export function nextVersion(versions: readonly string[], at: string, key: string): string | null {
  const index = versions.indexOf(at);
  if (key === "ArrowDown") return versions[(index + 1) % versions.length]!;
  if (key === "ArrowUp") return versions.at(index - 1)!;
  return key === "Home" ? versions[0]! : key === "End" ? versions.at(-1)! : null;
}

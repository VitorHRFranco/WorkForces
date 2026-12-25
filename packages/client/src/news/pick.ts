/** Para onde a tecla leva nos botões das versões, um embaixo do outro: as setas dão a volta; null para as outras teclas. */
export function nextVersion(versions: readonly string[], at: string, key: string): string | null {
  const index = versions.indexOf(at);
  if (key === "ArrowDown") return versions[(index + 1) % versions.length]!;
  if (key === "ArrowUp") return versions.at(index - 1)!;
  return key === "Home" ? versions[0]! : key === "End" ? versions.at(-1)! : null;
}

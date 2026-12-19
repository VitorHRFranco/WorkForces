/** Os downloads do último release, lidos da API do GitHub quando o site é publicado (nunca no navegador de quem visita). */

const REPO = "VitorHRFranco/WorkForces";

export type FileId = "windows" | "linux" | "server-windows" | "server-linux" | "server-linux-arm64";

export interface SiteFile {
  url: string;
  size: number;
}

export interface SiteRelease {
  version: string;
  files: Partial<Record<FileId, SiteFile>>;
}

export interface GithubRelease {
  tag_name: string;
  assets: { name: string; size: number; browser_download_url: string }[];
}

/** O nome fixo de cada pacote e como ele se chamava até a 0.1.6, com a versão no nome. */
const FILES: { id: FileId; name: string; versioned: RegExp; required: boolean }[] = [
  { id: "windows", name: "WorkForces-Setup.exe", versioned: /^WorkForces-Setup-[\d.]+\.exe$/, required: true },
  { id: "linux", name: "WorkForces.AppImage", versioned: /^WorkForces-[\d.]+-x86_64\.AppImage$/, required: true },
  { id: "server-windows", name: "WorkForces-Server-windows-x64.zip", versioned: /^WorkForces-Server-[\d.]+-windows-x64\.zip$/, required: true },
  { id: "server-linux", name: "WorkForces-Server-linux-x64.tar.gz", versioned: /^WorkForces-Server-[\d.]+-linux-x64\.tar\.gz$/, required: true },
  // Ainda não existe (#52): entra na página quando um release trouxer.
  { id: "server-linux-arm64", name: "WorkForces-Server-linux-arm64.tar.gz", versioned: /^WorkForces-Server-[\d.]+-linux-arm64\.tar\.gz$/, required: false },
];

export function siteRelease(release: GithubRelease): SiteRelease {
  const files: SiteRelease["files"] = {};
  for (const { id, name, versioned, required } of FILES) {
    const fixed = release.assets.find((asset) => asset.name === name);
    const asset = fixed ?? release.assets.find((candidate) => versioned.test(candidate.name));
    if (asset) {
      // O nome com versão não existe no release seguinte: só o fixo pode usar o endereço "latest".
      files[id] = { url: fixed ? `https://github.com/${REPO}/releases/latest/download/${name}` : asset.browser_download_url, size: asset.size };
    } else if (required) {
      throw new Error(`o release ${release.tag_name} não tem o ${name}`);
    }
  }
  return { version: release.tag_name.replace(/^v/, ""), files };
}

export async function fetchRelease(token?: string): Promise<SiteRelease> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  if (!response.ok) throw new Error(`a API do GitHub respondeu ${response.status} para o último release`);
  return siteRelease((await response.json()) as GithubRelease);
}

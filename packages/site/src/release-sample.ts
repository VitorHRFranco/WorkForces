import type { SiteRelease } from "./release.ts";

const url = (name: string): string => `https://github.com/VitorHRFranco/WorkForces/releases/latest/download/${name}`;

/** Dados de exemplo para o `pnpm build` e o `vite dev`, que não usam a rede. O site publicado sai do `build:pages`. */
export const SAMPLE_RELEASE: SiteRelease = {
  version: "0.0.0",
  files: {
    windows: { url: url("WorkForces-Setup.exe"), size: 141_024_011 },
    linux: { url: url("WorkForces.AppImage"), size: 133_685_522 },
    "server-windows": { url: url("WorkForces-Server-windows-x64.zip"), size: 36_702_678 },
    "server-linux": { url: url("WorkForces-Server-linux-x64.tar.gz"), size: 46_511_683 },
  },
};

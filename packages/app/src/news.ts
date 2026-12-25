import { compareVersions, latestNews, NEWS, NEWS_BEFORE, type NewsRelease } from "@workforces/protocol";

/**
 * As novidades que a pessoa ainda não viu (#137), ou null. Uma versão sem texto (a inventada pelo CI para testar a atualização)
 * não mostra nada, nem o que ficou para trás: isso aparece na próxima que tiver o seu.
 */
export function pendingNews(profile: { newsSeen: string | null; firstTime: boolean }, current: string, list: readonly NewsRelease[] = NEWS): { since: string; current: string } | null {
  if (profile.firstTime) return null;
  const since = profile.newsSeen ?? NEWS_BEFORE;
  const latest = latestNews(list, current)[0];
  return latest && compareVersions(latest.version, current) === 0 && compareVersions(current, since) > 0 ? { since, current } : null;
}

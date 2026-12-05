import { lang } from "./i18n";
export function formatDate(ms: number): string {
  return new Date(ms).toLocaleString(lang(), { dateStyle: "short", timeStyle: "short" });
}

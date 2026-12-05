import { INVITE_CODE_PATTERN, inviteAppLink } from "@workforces/protocol";
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";
import { apiError } from "./api-errors.js";

export const APP_DOWNLOAD_URL = "https://github.com/VitorHRFranco/WorkForces/releases/latest";

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function pageHtml(origin: string, host: string, code: string, pin: string | null): string {
  const link = escapeHtml(inviteAppLink(origin, code, pin));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>WorkForces invite</title>
<style>
  body { font-family: system-ui, sans-serif; background: #1b1d23; color: #e8e9ee; margin: 0; display: grid; place-items: center; min-height: 100vh; }
  main { max-width: 32rem; margin: 1rem; padding: 1.5rem; background: #262932; border-radius: 8px; }
  a.open { display: inline-block; padding: 0.6rem 1.2rem; background: #4f7cff; color: #fff; border-radius: 6px; text-decoration: none; font-weight: 600; }
  a { color: #8fb0ff; }
  code { word-break: break-all; }
</style>
</head>
<body>
<main>
<h1>WorkForces invite</h1>
<p>This invite opens the WorkForces app, where you create your account at the office <strong>${escapeHtml(host)}</strong>.</p>
<p><a class="open" href="${link}">Open in WorkForces</a></p>
<p>Don't have the app yet? <a href="${escapeHtml(APP_DOWNLOAD_URL)}">Download the installer</a>, install it and click "Open in WorkForces" again.</p>
<p>If the app doesn't open, copy this link and paste it into "Join with invite": <code>${escapeHtml(`${origin}/invite/${code}`)}</code></p>
</main>
<script>location.href = document.querySelector("a.open").href;</script>
</body>
</html>
`;
}

/** Página do link de convite (não consulta nem gasta o convite) e o 404 em JSON para tudo o que não é rota. */
export function registerInvitePage(app: FastifyInstance, ctx: AppContext): void {
  const notFound = apiError("not-found");
  app.get<{ Params: { code: string } }>("/invite/:code", (request, reply) => {
    const { code } = request.params;
    if (!INVITE_CODE_PATTERN.test(code)) return reply.code(404).send(notFound);
    const { origin, host } = ctx.config.publicUrl;
    return reply
      .header("content-type", "text/html; charset=utf-8")
      .header("cache-control", "no-store")
      .header("referrer-policy", "no-referrer")
      .header(
        "content-security-policy",
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      )
      .send(pageHtml(origin, host, code, ctx.pin?.current()?.pin ?? null));
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(notFound));
}

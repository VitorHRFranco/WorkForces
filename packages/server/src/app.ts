import Fastify, { type FastifyError, type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { AppContext } from "./context.js";
import { apiError } from "./http/api-errors.js";
import { sessionIdOf } from "./http/cookies.js";
import type { ApiErrorCode, Occupancy } from "@workforces/protocol";

/** Erros que o próprio Fastify gera (JSON quebrado, corpo grande demais…), no formato das outras respostas. */
const ERROR_CODE: Record<number, ApiErrorCode> = {
  400: "bad-request",
  403: "forbidden",
  404: "not-found",
  413: "too-large",
  415: "json-only",
};

/**
 * `occupancy`: a lotação do escritório para o `/api/health` (#70), conforme a sessão do pedido (o número de pessoas online só
 * vai a quem tem conta); sem ela (testes só da API), o campo não vai.
 */
export function buildApp(ctx: AppContext, https?: { key: string; cert: string }, occupancy?: (sessionId: string | null) => Occupancy): FastifyInstance {
  // logger desligado: o do Fastify registraria cada URL e cabeçalho; o servidor tem o log dele, com o que importa.
  // trustProxy: confia só no proxy imediatamente à frente (1 salto).
  const options: FastifyServerOptions = { logger: false, trustProxy: ctx.config.trustProxy ? (_address, hop) => hop < 1 : false, bodyLimit: 64 * 1024 };
  // Com `https` o Fastify muda de tipo; este é o único cast, para o resto do código seguir com o tipo HTTP.
  const app = Fastify({ ...options, ...(https ? { https } : {}) }) as unknown as FastifyInstance;
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    // Com o logger desligado, sem isto um erro interno sumiria. Vai o padrão da rota, não a URL com a busca.
    if (status === 500) ctx.log(`internal error on ${request.method} ${request.routeOptions.url ?? "(no route)"}: ${error.message}`);
    return reply.code(status).send(apiError(ERROR_CODE[status] ?? (status === 500 ? "internal" : "bad-request")));
  });
  // Rota que não existe responde no formato da API, como os outros erros.
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(apiError("not-found")));
  app.get("/api/health", async (request) => ({
    ok: true,
    name: ctx.config.officeName,
    passwordRequired: ctx.office.officePassword !== null,
    ...(occupancy ? { occupancy: occupancy(sessionIdOf(request.headers)) } : {}),
  }));
  return app;
}

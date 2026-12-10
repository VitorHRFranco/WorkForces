import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AdminActions } from "../admin/actions.js";
import type { AccountServices } from "../accounts/index.js";
import type { User } from "../accounts/users.js";
import type { AppContext } from "../context.js";
import { apiError } from "./api-errors.js";
import { sessionIdOf } from "./cookies.js";
import { AttemptLimiter } from "./limiter.js";

/** Pedidos de administração por admin por minuto (#71). */
const ADMIN_PER_MINUTE = 20;
const ADMIN_READS_PER_MINUTE = 60;
const SetAdminBody = z.object({ admin: z.boolean() });
const UserIdParam = z.object({ id: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER) });

export interface AdminRouteDeps {
  ctx: AppContext;
  accounts: AccountServices;
  admin: AdminActions;
}

/**
 * A administração pelo app (#71). Tudo é conferido aqui (o app só esconde os botões), nesta ordem: sessão, admin, limite,
 * alvo existe, alvo não é quem pede, alvo não é dono. O CSRF é o do gancho do `registerApi`, que vale para todas as rotas.
 */
export function registerAdminRoutes(app: FastifyInstance, deps: AdminRouteDeps): void {
  const { ctx, accounts, admin } = deps;
  const limiter = new AttemptLimiter(ADMIN_PER_MINUTE, 60_000, ctx.now);
  /** Ver os banidos tem cota própria, mais folgada: o painel a lê a cada abertura, e não pode gastar a das ações. */
  const reads = new AttemptLimiter(ADMIN_READS_PER_MINUTE, 60_000, ctx.now);

  /** O admin que pede, ou a resposta de erro já enviada. */
  const adminOf = (request: FastifyRequest, reply: FastifyReply, quota: AttemptLimiter = limiter): User | null => {
    const user = accounts.sessions.lookup(sessionIdOf(request.headers));
    if (!user) {
      void reply.code(401).send(apiError("login-required"));
      return null;
    }
    if (!user.isAdmin) {
      void reply.code(403).send(apiError("not-admin"));
      return null;
    }
    if (!quota.tryAcquire(String(user.id))) {
      void reply.code(429).send(apiError("admin-rate"));
      return null;
    }
    return user;
  };

  /** A conta alvo (inclusive banida), ou a resposta de erro já enviada. */
  const targetOf = (request: FastifyRequest, reply: FastifyReply, by: User) => {
    const param = UserIdParam.safeParse(request.params);
    const target = param.success ? accounts.users.byIdIncludingDisabled(param.data.id) : null;
    if (!target) {
      void reply.code(404).send(apiError("no-such-user"));
      return null;
    }
    if (target.id === by.id) {
      void reply.code(403).send(apiError("admin-target-self"));
      return null;
    }
    if (target.isOwner) {
      void reply.code(403).send(apiError("admin-target-owner"));
      return null;
    }
    return target;
  };

  const action = (verb: string, run: (targetId: number, request: FastifyRequest) => boolean) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const by = adminOf(request, reply);
      if (!by) return reply;
      const target = targetOf(request, reply, by);
      if (!target) return reply;
      if (!run(target.id, request)) return reply.code(400).send(apiError("bad-request"));
      ctx.log(`${by.name} ${verb} ${target.name}`);
      return reply.code(204).send();
    };

  app.post("/api/admin/users/:id/kick", action("kicked", (id) => (admin.kick(id), true)));
  app.post("/api/admin/users/:id/ban", action("banned", (id) => (admin.ban(id), true)));
  app.post("/api/admin/users/:id/unban", action("unbanned", (id) => (admin.unban(id), true)));
  app.put("/api/admin/users/:id/admin", async (request, reply) => {
    const body = SetAdminBody.safeParse(request.body);
    const verb = body.success && body.data.admin ? "promoted" : "demoted";
    return action(verb, (id) => {
      if (!body.success) return false;
      admin.setAdmin(id, body.data.admin);
      return true;
    })(request, reply);
  });
  app.get("/api/admin/banned", async (request, reply) => {
    if (!adminOf(request, reply, reads)) return reply;
    return reply.send({ users: accounts.users.disabled() });
  });
}

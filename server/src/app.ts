import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from "fastify";
import { existsSync } from "node:fs";
import { z, ZodError, type ZodType } from "zod";
import { can, type Permission } from "@shared/permissions.ts";
import { AppError } from "./errors.ts";
import { readSession, type Session } from "./services/auth.ts";
import type { Store } from "./store.ts";
import { registerRoutes } from "./routes/index.ts";

type AppWithAccess = FastifyInstance & { access: Map<string, Access> };
/** "public" needs no login. "locked" also works while the screen is locked. */
export type Access = Permission | "public" | "locked";
export interface Ctx<B, Q> { s: Store; req: FastifyRequest; reply: FastifyReply; session: Session; actor: Session["user"]; id: number; body: B; query: Q; can: (p: Permission) => boolean }
export type Route = <B = undefined, Q = undefined>(
  method: "GET" | "POST" | "PUT" | "DELETE", url: string, access: Access,
  handler: (c: Ctx<B, Q>) => unknown, schemas?: { body?: ZodType<B, unknown>; query?: ZodType<Q, unknown>; bodyLimit?: number },
) => void;
export interface AppOptions { store: Store; licenceKey: string | null; clientDir?: string; logger?: FastifyServerOptions["logger"] }
export const COOKIE = "arogya_session";
const CODE = /^[a-z_]+$/;

export function fieldErrors(e: ZodError): Record<string, string> {
  return Object.fromEntries(e.issues.map((i) => [i.path.join("."), CODE.test(i.message) ? i.message : "invalid"]));
}

/** Database errors repeat the values being saved, such as names and phones. Only the cause and the code lines are kept. */
export function safeError(e: unknown) {
  if (!(e instanceof Error)) return { message: "unknown error" };
  const cause = e.cause instanceof Error ? e.cause.message : null;
  return { name: e.name, message: cause ?? (/params:|Failed query/.test(e.message) ? "database error" : e.message), at: (e.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 12) };
}

export async function buildApp(o: AppOptions): Promise<AppWithAccess> {
  const { store: s } = o;
  // Request logging is off: addresses can contain customer names.
  const app = Fastify({ logger: o.logger ?? false, logController: new LogController({ disableRequestLogging: true }), bodyLimit: 1_000_000, trustProxy: false });
  await app.register(cookie);
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_r, body, done) => done(null, body));
  const access = new Map<string, Access>();

  app.addHook("onRequest", async (req, reply) => {
    reply.headers({
      "content-security-policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "cross-origin-resource-policy": "same-origin",
    });
    if (req.url.startsWith("/api/")) reply.header("cache-control", "no-store");
    // Only this computer's own address is accepted, so another website cannot point its name here.
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (host !== "localhost" && host !== "127.0.0.1") throw new AppError("bad_host", 403);
    if (req.method !== "GET" && req.method !== "HEAD") {
      const origin = req.headers.origin;
      if ((origin && origin !== `http://${req.headers.host}`) || !req.headers["x-csrf"]) throw new AppError("bad_origin", 403);
    }
  });

  const route: Route = (method, url, need, handler, schemas = {}) => {
    access.set(`${method} ${url}`, need);
    app.route({
      method, url: "/api" + url, ...(schemas.bodyLimit ? { bodyLimit: schemas.bodyLimit } : {}),
      handler: async (req, reply) => {
        const session = readSession(s, req.cookies[COOKIE]);
        if (need !== "public") {
          if (!session) throw new AppError("login_needed", 401);
          if (method !== "GET" && req.headers["x-csrf"] !== session.csrfToken) throw new AppError("bad_origin", 403);
          if (session.locked && need !== "locked") throw new AppError("locked", 401);
          if (need !== "locked" && !can(session.user.role, need)) throw new AppError("not_allowed", 403);
        }
        const params = req.params as { id?: string };
        const id = params.id === undefined ? 0 : z.coerce.number().int().positive().parse(params.id);
        const out = await handler({
          s, req, reply, session: session!, actor: session?.user as Session["user"], id,
          body: (schemas.body ? schemas.body.parse(req.body ?? {}) : undefined) as never, query: (schemas.query ? schemas.query.parse(req.query) : undefined) as never,
          can: (p) => !!session && can(session.user.role, p),
        });
        return out === undefined ? { ok: true } : out;
      },
    });
  };
  registerRoutes(route, o.licenceKey);

  app.setErrorHandler((e: unknown, req, reply) => {
    if (e instanceof ZodError) return reply.status(400).send({ code: "validation", params: {}, fields: fieldErrors(e) });
    if (e instanceof AppError) return reply.status(e.status).send({ code: e.code, params: e.params, fields: e.fields });
    const status = (e as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ code: status === 413 ? "file_too_big" : "bad_request", params: {}, fields: {} });
    // The route pattern is logged, never the real address or the data sent.
    req.log.error({ route: req.routeOptions.url, method: req.method, error: safeError(e) }, "request failed");
    return reply.status(500).send({ code: "server_error", params: {}, fields: {} });
  });
  if (o.clientDir && existsSync(o.clientDir)) await app.register(fastifyStatic, { root: o.clientDir, setHeaders: (r, p) => { r.header("cache-control", p.includes("assets") ? "public, max-age=31536000, immutable" : "no-cache"); } });
  app.setNotFoundHandler((req, reply) =>
    req.method === "GET" && !req.url.startsWith("/api/") && o.clientDir && !/\.\w+$/.test(req.url.split("?")[0]!) ? reply.sendFile("index.html") : reply.status(404).send({ code: "not_found", params: {}, fields: {} }));
  await app.ready();
  return Object.assign(app as unknown as FastifyInstance, { access });
}

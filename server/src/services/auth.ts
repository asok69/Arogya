import { randomBytes, timingSafeEqual } from "node:crypto";
import { argon2id, argon2Verify } from "hash-wasm";
import { eq } from "drizzle-orm";
import { AppError, notFound } from "../errors.ts";
import { sessions, users } from "../db/schema.ts";
import { sha256, type Actor, type Store } from "../store.ts";
import { audit, getConfig } from "./common.ts";

/** OWASP minimum for Argon2id: 19 MiB, 2 passes. */
export const hashPassword = (password: string) =>
  argon2id({ password: password.normalize("NFKC"), salt: randomBytes(16), memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32, outputType: "encoded" });
const verify = (password: string, hash: string) => argon2Verify({ password: password.normalize("NFKC"), hash });
let dummy: Promise<string> | undefined;

type User = typeof users.$inferSelect;
export interface Session { tokenHash: string; csrfToken: string; locked: boolean; user: Actor & { username: string; lang: "en" | "ne" } }

/** Five wrong tries, then a wait that doubles each time, up to 15 minutes. Cleared by a correct login. */
const tries = new WeakMap<Store, Map<string, { count: number; until: number }>>();
const failsOf = (s: Store) => { let m = tries.get(s); if (!m) tries.set(s, (m = new Map())); return m; };
function guardLogin(s: Store, key: string, now: number) {
  const f = failsOf(s).get(key);
  if (f && f.until > now) throw new AppError("too_many_tries", 429, { seconds: Math.ceil((f.until - now) / 1000) });
}
function failedLogin(s: Store, key: string, now: number) {
  const fails = failsOf(s);
  if (fails.size > 500) fails.clear();
  const count = (fails.get(key)?.count ?? 0) + 1;
  fails.set(key, { count, until: count < 5 ? 0 : now + Math.min(900_000, 30_000 * 2 ** (count - 5)) });
}

export const hasOwner = (s: Store) => s.num("select count(*) from users") > 0;

function newRecoveryCode() {
  const letters = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
  const raw = Array.from(randomBytes(20), (b) => letters[b % letters.length]).join("");
  return raw.replace(/(.{5})(?=.)/g, "$1-");
}
const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

export async function setupOwner(s: Store, input: { name: string; username: string; password: string }) {
  if (hasOwner(s)) throw new AppError("already_set_up", 403);
  const passwordHash = await hashPassword(input.password), code = newRecoveryCode();
  const id = s.tx(() => {
    if (hasOwner(s)) throw new AppError("already_set_up", 403);
    const u = s.db.insert(users).values({ name: input.name, username: input.username, role: "owner", passwordHash, recoveryCodeHash: sha256(cleanCode(code)), createdAt: s.nowIso() }).returning().get();
    audit(s, { id: u.id, role: "owner", name: u.name }, "user.create", "users", u.id, undefined, { username: u.username, role: u.role });
    return u.id;
  });
  return { recoveryCode: code, token: startSession(s, id) };
}

export function startSession(s: Store, userId: number): string {
  const token = randomBytes(32).toString("base64url");
  s.db.insert(sessions).values({ tokenHash: sha256(token), userId, csrfToken: randomBytes(24).toString("base64url"), createdAt: s.nowIso(), lastSeenAt: s.now().getTime() }).run();
  return token;
}

async function checkPassword(s: Store, key: string, user: User | undefined, password: string) {
  const now = s.now().getTime();
  guardLogin(s, key, now);
  const ok = await verify(password, user?.passwordHash ?? (await (dummy ??= hashPassword("no such user"))));
  if (!ok || !user?.isActive) { failedLogin(s, key, now); throw new AppError("wrong_login", 401); }
  failsOf(s).delete(key);
}
export async function login(s: Store, username: string, password: string) {
  const user = s.db.select().from(users).where(eq(users.username, username)).get();
  await checkPassword(s, username, user, password);
  return startSession(s, user!.id);
}

const MAX_AGE = 12 * 3600_000;
export function readSession(s: Store, token: string | undefined): Session | null {
  if (!token) return null;
  const tokenHash = sha256(token), now = s.now().getTime();
  const r = s.get<{ csrfToken: string; lastSeenAt: number; lockedAt: number | null; createdAt: string; id: number; name: string; role: "owner" | "staff"; username: string; lang: "en" | "ne" }>(
    `select x.csrf_token, x.last_seen_at, x.locked_at, x.created_at, u.id, u.name, u.role, u.username, u.lang
     from sessions x join users u on u.id = x.user_id where x.token_hash = ? and u.is_active = 1`, tokenHash);
  if (!r) return null;
  if (now - Date.parse(r.createdAt) > MAX_AGE) { endSession(s, tokenHash); return null; }
  const locked = r.lockedAt !== null || now - r.lastSeenAt > getConfig(s).limits.idleMinutes * 60_000;
  if (locked && r.lockedAt === null) lockSession(s, tokenHash);
  else if (!locked && now - r.lastSeenAt > 5_000) s.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.tokenHash, tokenHash)).run();
  return { tokenHash, csrfToken: r.csrfToken, locked, user: { id: r.id, name: r.name, role: r.role, username: r.username, lang: r.lang } };
}
export const lockSession = (s: Store, tokenHash: string) => void s.db.update(sessions).set({ lockedAt: s.now().getTime() }).where(eq(sessions.tokenHash, tokenHash)).run();
export const endSession = (s: Store, tokenHash: string) => void s.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
export async function unlock(s: Store, session: Session, password: string) {
  const user = s.db.select().from(users).where(eq(users.id, session.user.id)).get();
  await checkPassword(s, session.user.username, user, password);
  s.db.update(sessions).set({ lockedAt: null, lastSeenAt: s.now().getTime() }).where(eq(sessions.tokenHash, session.tokenHash)).run();
}

/** Replaces a forgotten owner password. The code works once, and a new one is returned. */
export async function recover(s: Store, input: { username: string; code: string; password: string }) {
  const now = s.now().getTime(), key = "recover:" + input.username;
  guardLogin(s, key, now);
  const user = s.db.select().from(users).where(eq(users.username, input.username)).get();
  const given = Buffer.from(sha256(cleanCode(input.code)));
  if (!user?.isActive || !user.recoveryCodeHash || !timingSafeEqual(given, Buffer.from(user.recoveryCodeHash))) { failedLogin(s, key, now); throw new AppError("wrong_code", 401, {}, { code: "wrong_code" }); }
  const passwordHash = await hashPassword(input.password), code = newRecoveryCode();
  s.tx(() => {
    s.db.update(users).set({ passwordHash, recoveryCodeHash: sha256(cleanCode(code)) }).where(eq(users.id, user.id)).run();
    s.db.delete(sessions).where(eq(sessions.userId, user.id)).run();
    audit(s, user, "user.recover", "users", user.id);
  });
  failsOf(s).delete(key); failsOf(s).delete(input.username);
  return { recoveryCode: code };
}
export async function changePassword(s: Store, session: Session, current: string, next: string) {
  const user = s.db.select().from(users).where(eq(users.id, session.user.id)).get();
  if (!user) throw notFound();
  if (!(await verify(current, user.passwordHash))) throw new AppError("wrong_password", 409, {}, { current: "wrong_password" });
  const passwordHash = await hashPassword(next);
  s.tx(() => {
    s.db.update(users).set({ passwordHash }).where(eq(users.id, user.id)).run();
    s.sqlite.prepare("delete from sessions where user_id = ? and token_hash <> ?").run(user.id, session.tokenHash);
    audit(s, user, "user.password", "users", user.id);
  });
}
export function newOwnerCode(s: Store, actor: Actor) {
  const code = newRecoveryCode();
  s.tx(() => { s.db.update(users).set({ recoveryCodeHash: sha256(cleanCode(code)) }).where(eq(users.id, actor.id)).run(); audit(s, actor, "user.new_code", "users", actor.id); });
  return { recoveryCode: code };
}

export const listUsers = (s: Store) => s.all("select id, name, username, role, is_active from users order by is_active desc, name");
export async function createUser(s: Store, actor: Actor, input: { name: string; username: string; password: string; role: "owner" | "staff" }) {
  if (s.num("select count(*) from users where username = ?", input.username)) throw new AppError("already_used", 409, {}, { username: "already_used" });
  const passwordHash = await hashPassword(input.password);
  return s.tx(() => {
    const u = s.db.insert(users).values({ name: input.name, username: input.username, role: input.role, passwordHash, createdAt: s.nowIso() }).returning({ id: users.id }).get();
    audit(s, actor, "user.create", "users", u.id, undefined, { username: input.username, role: input.role });
    return u;
  });
}
export async function editUser(s: Store, actor: Actor, id: number, input: { name: string; role: "owner" | "staff"; isActive: boolean; password?: string | undefined }) {
  const passwordHash = input.password ? await hashPassword(input.password) : undefined;
  s.tx(() => {
    const old = s.db.select().from(users).where(eq(users.id, id)).get();
    if (!old) throw notFound();
    const otherOwners = s.num("select count(*) from users where role = 'owner' and is_active = 1 and id <> ?", id);
    if (old.role === "owner" && (input.role !== "owner" || !input.isActive) && otherOwners === 0) throw new AppError("last_owner");
    s.db.update(users).set({ name: input.name, role: input.role, isActive: input.isActive, ...(passwordHash ? { passwordHash } : {}) }).where(eq(users.id, id)).run();
    if (!input.isActive || passwordHash || input.role !== old.role) s.db.delete(sessions).where(eq(sessions.userId, id)).run();
    audit(s, actor, "user.change", "users", id, { name: old.name, role: old.role, isActive: old.isActive }, { name: input.name, role: input.role, isActive: input.isActive, passwordChanged: !!passwordHash });
  });
}

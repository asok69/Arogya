import type { Config } from "@shared/schemas.ts";
import type { Role } from "@shared/permissions.ts";
import type { LicenceState } from "../../server/src/services/licence.ts";

export class ApiError extends Error {
  constructor(public code: string, public params: Record<string, string | number> = {}, public fields: Record<string, string> = {}) { super(code); }
}
export interface Me { state: "setup" | "login" | "locked" | "ready"; shopName?: string; csrf: string; user: { id: number; name: string; username: string; role: Role; lang: "en" | "ne" }; today: string; config: Config; licence: LicenceState; /** Changes when the shop logo changes. */ logo: string | null }
let csrf = "public";
export const setCsrf = (v: string | undefined) => { csrf = v ?? "public"; };
export const events = { onSession: () => {}, lastRequest: Date.now() };

export async function api<T = unknown>(method: "GET" | "POST" | "PUT", url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const raw = body instanceof Blob;
  let r: Response;
  try {
    r = await fetch("/api" + url, { method, headers: { ...(method === "GET" ? {} : { "x-csrf": csrf, "content-type": raw ? "application/octet-stream" : "application/json" }), ...headers }, ...(method === "GET" ? {} : { body: raw ? body : JSON.stringify(body ?? {}) }) });
  } catch { throw new ApiError("network"); }
  events.lastRequest = Date.now();
  const data = await r.json().catch(() => null);
  if (r.ok) return data as T;
  const code = data?.code ?? "server_error";
  if (code === "locked" || code === "login_needed") events.onSession();
  throw new ApiError(code, data?.params, data?.fields);
}
export const get = <T,>(url: string) => api<T>("GET", url);
export const post = <T,>(url: string, body?: unknown) => api<T>("POST", url, body);
export const put = <T,>(url: string, body?: unknown) => api<T>("PUT", url, body);
/** randomUUID also works on http://localhost, which browsers treat as secure. */
export const newKey = () => crypto.randomUUID();

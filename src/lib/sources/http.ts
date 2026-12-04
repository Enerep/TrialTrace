/** Small fetch helpers shared by the source clients: timeout, polite User-Agent, tiny TTL cache. */

const UA = `TrialTrace/0.1 (open-source research tool${process.env.TRIALTRACE_CONTACT ? `; ${process.env.TRIALTRACE_CONTACT}` : ""})`;

export class UpstreamError extends Error {
  constructor(
    public source: string,
    message: string,
  ) {
    super(`${source}: ${message}`);
  }
}

export async function getJson<T>(source: string, url: string, timeoutMs = 20_000): Promise<T> {
  return request<T>(source, url, undefined, timeoutMs, "json");
}

/** POST a JSON body (e.g. a GraphQL query). Cached like `getJson`, keyed by URL and body. */
export async function postJson<T>(source: string, url: string, body: unknown, timeoutMs = 20_000): Promise<T> {
  return request<T>(source, url, { body: JSON.stringify(body), type: "application/json" }, timeoutMs, "json");
}

/** POST form fields (NCBI E-utilities take long queries this way). Cached like `getJson`. */
export async function postForm<K extends "json" | "text">(
  source: string,
  url: string,
  fields: Record<string, string>,
  kind: K,
  timeoutMs = 20_000,
): Promise<K extends "json" ? unknown : string> {
  return request(source, url, { body: new URLSearchParams(fields).toString(), type: "application/x-www-form-urlencoded" }, timeoutMs, kind);
}

async function request<T>(source: string, url: string, body: { body: string; type: string } | undefined, timeoutMs: number, kind: "json" | "text"): Promise<T> {
  const key = body === undefined ? url : `${url}\n${body.body}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value as T;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { accept: kind === "json" ? "application/json" : "text/plain", "user-agent": UA };
    if (body) headers["content-type"] = body.type;
    const res = await fetch(url, { method: body ? "POST" : "GET", headers, body: body?.body, signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) throw new UpstreamError(source, `HTTP ${res.status}`);
    const value = (kind === "json" ? await res.json() : await res.text()) as T;
    remember(key, value);
    return value;
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    throw new UpstreamError(source, (e as Error).name === "AbortError" ? `timed out after ${timeoutMs / 1000}s` : (e as Error).message);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Stop waiting for a slow upstream after `ms`. The underlying request keeps running, so if it
 * finishes later it still fills the cache for the next search; this request just moves on.
 */
export function withDeadline<T>(promise: Promise<T>, ms: number, source: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new UpstreamError(source, `no response within ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

// --- in-memory TTL cache (per server instance; good enough for a public read-only API) ---
const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 300;
const cache = new Map<string, { value: unknown; expires: number }>();

function remember(key: string, value: unknown) {
  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expires: Date.now() + TTL_MS });
}

export function qs(params: Record<string, string | number | undefined | null>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  return u.toString();
}

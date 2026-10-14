// 2026.10.14 Security helpers
// security.ts — CSRF token generation/validation and strict blob guard wrapper.

import {
  sha256Hex,
  timingSafeEqualText,
  type BlobStore,
  type BlobMarkOptions,
  withBlobGuard,
} from "./core.ts";

export function withBlobGuardStrict<T>(
  blob: BlobStore,
  key: string,
  task: () => Promise<T>,
  options: BlobMarkOptions = {},
): Promise<T> {
  return withBlobGuard(blob, key, task, { ...options, strict: true });
}

const ADMIN_CSRF_HEADER = "x-admin-csrf";
const DEFAULT_CSRF_TTL_MS = 5 * 60_000; // 5 minutes

export function adminCsrfSecret(): string {
  return (Deno.env.get("ADMIN_CSRF_SECRET") || "").trim();
}

export async function generateAdminCsrfToken(
  username: string,
  ttlMs = DEFAULT_CSRF_TTL_MS,
): Promise<string> {
  const secret = adminCsrfSecret();
  if (!secret) throw new Error("ADMIN_CSRF_SECRET is not set");
  const exp = String(Date.now() + ttlMs);
  const payload = `${username}:${exp}`;
  const sig = await sha256Hex(`${payload}:${secret}`);
  return `${payload}:${sig}`; // format: username:exp:sig
}

export async function validateAdminCsrfToken(
  token: string | null | undefined,
  username: string,
): Promise<boolean> {
  if (!token) return false;
  const parts = String(token).split(":");
  if (parts.length < 3) return false;
  const sig = parts.pop()!;
  const exp = parts.pop()!;
  const user = parts.join(":");
  if (user !== username) return false;
  if (!/^\d+$/.test(exp)) return false;
  if (Date.now() > Number(exp)) return false;
  const secret = adminCsrfSecret();
  if (!secret) return false;
  const expected = await sha256Hex(`${user}:${exp}:${secret}`);
  return timingSafeEqualText(expected, sig);
}

export async function validateAdminCsrfHeader(
  req: Request,
  username: string,
): Promise<boolean> {
  const token = req.headers.get(ADMIN_CSRF_HEADER) || "";
  return await validateAdminCsrfToken(token, username);
}

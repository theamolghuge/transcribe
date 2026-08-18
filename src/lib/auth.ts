/**
 * Single-user password gate. Sessions are stateless: the cookie holds an expiry
 * plus an HMAC of that expiry, so nothing needs storing server-side.
 *
 * Runs in the proxy as well as route handlers, so it uses Web Crypto only.
 */

export const SESSION_COOKIE = "transcribe_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

const encoder = new TextEncoder();

/** Signing key. Falls back to the password so a single env var is enough to deploy. */
export function authSecret(): string | undefined {
  return process.env.AUTH_SECRET || process.env.APP_PASSWORD || undefined;
}

/**
 * Production always demands a password; local dev only does once one is set, so
 * `npm run dev` never locks you out of your own machine.
 */
export function protectionRequired(): boolean {
  return process.env.NODE_ENV === "production" || Boolean(process.env.APP_PASSWORD);
}

function toBase64Url(buffer: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Compares in constant time. Both sides are hashed first so lengths never differ. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const x = new Uint8Array(left);
  const y = new Uint8Array(right);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function passwordMatches(submitted: string): Promise<boolean> {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return false;
  return safeEqual(submitted, expected);
}

export async function createSessionToken(): Promise<string> {
  const secret = authSecret();
  if (!secret) throw new Error("APP_PASSWORD is not set.");
  const expiresAt = String(Date.now() + SESSION_TTL_SECONDS * 1000);
  return `${expiresAt}.${await sign(secret, expiresAt)}`;
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  const secret = authSecret();
  if (!secret || !token) return false;

  const separator = token.indexOf(".");
  if (separator === -1) return false;

  const expiresAt = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expiry = Number(expiresAt);
  if (!Number.isFinite(expiry) || expiry < Date.now()) return false;

  return safeEqual(signature, await sign(secret, expiresAt));
}

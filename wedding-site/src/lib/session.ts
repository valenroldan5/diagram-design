import { cookies } from "next/headers";
import { config } from "./config";
import { randomId, sign, timingSafeEqual } from "./crypto";

const COOKIE = "boda_admin";
const MAX_AGE_SECONDS = 60 * 60 * 8;

/** `<expiresAt>.<nonce>.<hmac>` — stateless, signed, HttpOnly. */
function issue(): string {
  const body = `${Date.now() + MAX_AGE_SECONDS * 1000}.${randomId(12)}`;
  return `${body}.${sign(body)}`;
}

function verify(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [expires, nonce, signature] = parts;
  if (!timingSafeEqual(sign(`${expires}.${nonce}`), signature)) return false;
  return Number(expires) > Date.now();
}

export async function createAdminSession(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE, issue(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function destroyAdminSession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE);
}

export async function isAdmin(): Promise<boolean> {
  const store = await cookies();
  return verify(store.get(COOKIE)?.value);
}

/** Constant-time password check against ADMIN_PASSWORD. */
export function passwordMatches(candidate: string): boolean {
  if (!config.admin.password) return false;
  return timingSafeEqual(sign(candidate), sign(config.admin.password));
}

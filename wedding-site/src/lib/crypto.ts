import crypto from "node:crypto";
import { config } from "./config";

/** 32-byte key derived from SESSION_SECRET, used for AES-256-GCM at rest. */
function key(purpose: string): Buffer {
  if (!config.sessionSecret) {
    throw new Error("SESSION_SECRET is not set");
  }
  return crypto.hkdfSync(
    "sha256",
    Buffer.from(config.sessionSecret, "utf8"),
    Buffer.from("boda-paula-alejandro"),
    Buffer.from(purpose),
    32,
  ) as unknown as Buffer;
}

/** Encrypts a Google refresh token before it touches disk or Redis. */
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key("storage"), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(payload: string): string | null {
  try {
    const [iv, tag, data] = payload.split(".").map((p) => Buffer.from(p, "base64url"));
    if (!iv || !tag || !data) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", key("storage"), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function sign(value: string): string {
  return crypto.createHmac("sha256", key("cookie")).update(value).digest("base64url");
}

export function timingSafeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function randomId(bytes = 16): string {
  return crypto.randomBytes(bytes).toString("hex");
}

import { config } from "./config";

export type DetectedType = { mime: string; ext: string; kind: "image" | "video" };

const ASCII = (buf: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...buf.slice(start, end));

const HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "heim",
  "heis",
  "hevm",
  "heif",
  "mif1",
  "msf1",
]);
const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso4",
  "iso5",
  "iso6",
  "mp41",
  "mp42",
  "avc1",
  "mmp4",
  "M4V ",
  "M4VP",
  "dash",
]);

/**
 * Content sniffing: the browser-supplied MIME type and the extension are both
 * attacker-controlled, so the first bytes decide what we accept.
 */
export function detectType(head: Uint8Array): DetectedType | null {
  if (head.length < 12) return null;

  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg", kind: "image" };
  }
  if (
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png", kind: "image" };
  }
  if (ASCII(head, 0, 4) === "RIFF" && ASCII(head, 8, 12) === "WEBP") {
    return { mime: "image/webp", ext: "webp", kind: "image" };
  }
  if (ASCII(head, 0, 4) === "GIF8") {
    return { mime: "image/gif", ext: "gif", kind: "image" };
  }
  if (ASCII(head, 4, 8) === "ftyp") {
    const brand = ASCII(head, 8, 12);
    if (HEIF_BRANDS.has(brand)) {
      return { mime: "image/heic", ext: "heic", kind: "image" };
    }
    if (brand === "qt  ") {
      return { mime: "video/quicktime", ext: "mov", kind: "video" };
    }
    if (MP4_BRANDS.has(brand)) {
      return { mime: "video/mp4", ext: "mp4", kind: "video" };
    }
  }
  return null;
}

export function validateSize(size: number): string | null {
  if (!Number.isFinite(size) || size <= 0) return "Archivo vacío.";
  if (size > config.limits.maxFileBytes) {
    const mb = Math.round(config.limits.maxFileBytes / (1024 * 1024));
    return `El archivo supera el máximo de ${mb} MB.`;
  }
  return null;
}

/**
 * Drive filenames are just strings, but we still strip anything that could
 * confuse a desktop client later (path separators, control chars, RTL marks).
 */
export function safeBaseName(original: string): string {
  const withoutPath = original.split(/[\\/]/).pop() ?? "foto";
  const withoutExt = withoutPath.replace(/\.[^.]{1,10}$/, "");
  const cleaned = withoutExt
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60);
  return cleaned || "foto";
}

/** `IMG_1234_20260815_142355_a83f.jpg` — readable, sortable, collision-free. */
export function uniqueFileName(original: string, ext: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = Math.random().toString(16).slice(2, 6);
  return `${safeBaseName(original)}_${stamp}_${suffix}.${ext}`;
}

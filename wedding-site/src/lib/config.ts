/**
 * Central place where every environment variable is read. Nothing in this file
 * is ever imported from a client component, so secrets stay on the server.
 */

const num = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const trimSlash = (value: string) => value.replace(/\/+$/, "");

export const config = {
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? "",
    /** Set to run without a writable disk: the connection lives in the env. */
    refreshToken: process.env.GOOGLE_REFRESH_TOKEN ?? "",
    folderId: process.env.GOOGLE_DRIVE_FOLDER_ID ?? "",
    folderName: process.env.GOOGLE_DRIVE_FOLDER_NAME ?? "",
  },
  admin: {
    password: process.env.ADMIN_PASSWORD ?? "",
  },
  sessionSecret: process.env.SESSION_SECRET ?? "",
  dataDir: process.env.DATA_DIR ?? ".data",
  redis: {
    url: process.env.UPSTASH_REDIS_REST_URL ?? "",
    token: process.env.UPSTASH_REDIS_REST_TOKEN ?? "",
  },
  limits: {
    maxFileBytes: num(process.env.MAX_FILE_SIZE_MB, 25) * 1024 * 1024,
    maxFilesPerUpload: num(process.env.MAX_FILES_PER_UPLOAD, 30),
    uploadsPerWindow: num(process.env.RATE_LIMIT_UPLOADS_PER_WINDOW, 120),
    windowMs: 10 * 60 * 1000,
  },
  /** `auto` = resumable session straight to Google, proxy as fallback. */
  uploadMode: (process.env.UPLOAD_MODE === "proxy" ? "proxy" : "auto") as
    | "auto"
    | "proxy",
} as const;

/** Public origin used by the QR generator and OAuth redirect fallbacks. */
export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return trimSlash(explicit);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${trimSlash(process.env.VERCEL_PROJECT_PRODUCTION_URL)}`;
  }
  if (process.env.VERCEL_URL) return `https://${trimSlash(process.env.VERCEL_URL)}`;
  return "http://localhost:3000";
}

export function redirectUri(): string {
  return config.google.redirectUri || `${siteUrl()}/api/admin/drive/callback`;
}

/** Fails loudly at request time instead of silently misbehaving. */
export function assertConfigured(): string[] {
  const missing: string[] = [];
  if (!config.google.clientId) missing.push("GOOGLE_CLIENT_ID");
  if (!config.google.clientSecret) missing.push("GOOGLE_CLIENT_SECRET");
  if (!config.sessionSecret) missing.push("SESSION_SECRET");
  if (!config.admin.password) missing.push("ADMIN_PASSWORD");
  return missing;
}

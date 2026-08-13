import { config, redirectUri } from "../config";
import { getRefreshToken } from "../store";

/**
 * Only `drive.file` is requested: it lets the app create and manage the files
 * and folders it creates itself, and nothing else in the organizer's Drive.
 * Set GOOGLE_OAUTH_SCOPE to the full `drive` scope only if the organizer needs
 * to upload into a folder that was created outside this app (see README).
 */
export const SCOPE =
  process.env.GOOGLE_OAUTH_SCOPE || "https://www.googleapis.com/auth/drive.file";

const TOKEN_URL =
  (process.env.NODE_ENV !== "production" && process.env.GOOGLE_TOKEN_URL) ||
  "https://oauth2.googleapis.com/token";

export function buildAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPE,
    // Required to receive a refresh token that survives restarts.
    access_type: "offline",
    // Forces Google to hand out a refresh token even on re-authorisation.
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
};

export async function exchangeCode(code: string): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Google token exchange failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as TokenResponse;
}

/** Access tokens live ~1h; cache them in module scope between requests. */
let cached: { token: string; expiresAt: number } | null = null;

export async function getAccessToken(force = false): Promise<string> {
  if (!force && cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    throw new DriveNotConnectedError();
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    cached = null;
    const detail = await res.text();
    if (res.status === 400 || res.status === 401) {
      throw new DriveNotConnectedError(`Refresh token rejected: ${detail}`);
    }
    throw new Error(`Google token refresh failed (${res.status}): ${detail}`);
  }

  const json = (await res.json()) as TokenResponse;
  cached = {
    token: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
  return cached.token;
}

export function resetTokenCache(): void {
  cached = null;
}

export class DriveNotConnectedError extends Error {
  constructor(message = "Google Drive no está conectado.") {
    super(message);
    this.name = "DriveNotConnectedError";
  }
}

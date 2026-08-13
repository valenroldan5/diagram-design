import { promises as fs } from "node:fs";
import path from "node:path";
import { config } from "./config";
import { decrypt, encrypt } from "./crypto";

export type UploadEvent = {
  name: string;
  size: number;
  at: string;
  driveFileId?: string;
};

export type WeddingState = {
  /** Google refresh token, encrypted with AES-256-GCM (never stored in clear). */
  refreshTokenEnc?: string;
  connectedEmail?: string;
  connectedAt?: string;
  folderId?: string;
  folderName?: string;
  stats: {
    uploadSessions: number;
    files: number;
    bytes: number;
    errors: number;
    lastUploadAt?: string;
    lastErrorAt?: string;
    lastErrorMessage?: string;
    recent: UploadEvent[];
  };
};

const EMPTY: WeddingState = {
  stats: { uploadSessions: 0, files: 0, bytes: 0, errors: 0, recent: [] },
};

const KEY = "boda:state";
const useRedis = () => Boolean(config.redis.url && config.redis.token);
const filePath = () => path.resolve(process.cwd(), config.dataDir, "state.json");

async function redisCommand(command: (string | number)[]): Promise<unknown> {
  const res = await fetch(config.redis.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.redis.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis error ${res.status}`);
  const json = (await res.json()) as { result?: unknown };
  return json.result;
}

async function readRaw(): Promise<WeddingState> {
  try {
    if (useRedis()) {
      const value = (await redisCommand(["GET", KEY])) as string | null;
      return value ? { ...EMPTY, ...(JSON.parse(value) as WeddingState) } : { ...EMPTY };
    }
    const text = await fs.readFile(filePath(), "utf8");
    return { ...EMPTY, ...(JSON.parse(text) as WeddingState) };
  } catch {
    return { ...EMPTY, stats: { ...EMPTY.stats, recent: [] } };
  }
}

async function writeRaw(state: WeddingState): Promise<void> {
  const payload = JSON.stringify(state);
  if (useRedis()) {
    await redisCommand(["SET", KEY, payload]);
    return;
  }
  const target = filePath();
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp`;
  await fs.writeFile(tmp, payload, { mode: 0o600 });
  await fs.rename(tmp, target);
}

/**
 * Environment variables win over stored state so a serverless deploy can run
 * fully stateless (see GOOGLE_REFRESH_TOKEN in .env.example).
 */
export async function getState(): Promise<WeddingState> {
  const stored = await readRaw();
  return {
    ...stored,
    folderId: config.google.folderId || stored.folderId,
    folderName: config.google.folderName || stored.folderName,
  };
}

/** Read-modify-write. Concurrency here is a handful of admin clicks, not a race. */
export async function updateState(
  mutate: (state: WeddingState) => WeddingState | void,
): Promise<WeddingState> {
  const current = await readRaw();
  const next = mutate(current) ?? current;
  await writeRaw(next);
  return next;
}

export async function getRefreshToken(): Promise<string | null> {
  if (config.google.refreshToken) return config.google.refreshToken;
  const state = await readRaw();
  return state.refreshTokenEnc ? decrypt(state.refreshTokenEnc) : null;
}

export async function saveConnection(input: {
  refreshToken?: string;
  email?: string;
}): Promise<void> {
  await updateState((state) => {
    if (input.refreshToken) state.refreshTokenEnc = encrypt(input.refreshToken);
    if (input.email) state.connectedEmail = input.email;
    state.connectedAt = new Date().toISOString();
    return state;
  });
}

export async function clearConnection(): Promise<void> {
  await updateState((state) => ({
    ...EMPTY,
    stats: state.stats,
  }));
}

export async function recordUpload(event: UploadEvent): Promise<void> {
  await updateState((state) => {
    state.stats.files += 1;
    state.stats.bytes += event.size;
    state.stats.lastUploadAt = event.at;
    state.stats.recent = [event, ...state.stats.recent].slice(0, 12);
    return state;
  });
}

export async function recordSession(files: number): Promise<void> {
  await updateState((state) => {
    state.stats.uploadSessions += 1;
    void files;
    return state;
  });
}

export async function recordError(message: string): Promise<void> {
  await updateState((state) => {
    state.stats.errors += 1;
    state.stats.lastErrorAt = new Date().toISOString();
    state.stats.lastErrorMessage = message.slice(0, 300);
    return state;
  });
}

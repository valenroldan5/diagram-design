import { getAccessToken, resetTokenCache } from "./oauth";

/**
 * Endpoint overrides exist so the upload pipeline can be exercised end-to-end
 * against a local stand-in for Google. They are ignored in production builds.
 */
const testable = process.env.NODE_ENV !== "production";
const API = (testable && process.env.GOOGLE_API_BASE) || "https://www.googleapis.com/drive/v3";
const UPLOAD_API =
  (testable && process.env.GOOGLE_UPLOAD_BASE) || "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export type DriveFolder = { id: string; name: string; webViewLink?: string };
export type DriveFile = { id: string; name: string; webViewLink?: string; size?: string };

export class DriveApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "DriveApiError";
    this.status = status;
  }
}

/** Single place that attaches the bearer token and retries once on a 401. */
async function driveFetch(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const token = await getAccessToken();
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (res.status === 401 && retry) {
    resetTokenCache();
    await getAccessToken(true);
    return driveFetch(url, init, false);
  }
  return res;
}

async function asJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw new DriveApiError(res.status, `${res.status} ${await res.text()}`);
  }
  return (await res.json()) as T;
}

/** Works with the narrow `drive.file` scope and gives us the connected email. */
export async function getAccountInfo(): Promise<{
  email?: string;
  displayName?: string;
  usedBytes?: number;
  limitBytes?: number;
}> {
  const res = await driveFetch(`${API}/about?fields=user(emailAddress,displayName),storageQuota`);
  const json = await asJson<{
    user?: { emailAddress?: string; displayName?: string };
    storageQuota?: { usage?: string; limit?: string };
  }>(res);
  return {
    email: json.user?.emailAddress,
    displayName: json.user?.displayName,
    usedBytes: json.storageQuota?.usage ? Number(json.storageQuota.usage) : undefined,
    limitBytes: json.storageQuota?.limit ? Number(json.storageQuota.limit) : undefined,
  };
}

/**
 * With `drive.file` this lists the folders this app created — which is exactly
 * the set of folders it is allowed to upload into.
 */
export async function listFolders(): Promise<DriveFolder[]> {
  const params = new URLSearchParams({
    q: `mimeType='${FOLDER_MIME}' and trashed=false`,
    fields: "files(id,name,webViewLink)",
    orderBy: "createdTime desc",
    pageSize: "50",
    spaces: "drive",
  });
  const res = await driveFetch(`${API}/files?${params}`);
  const json = await asJson<{ files?: DriveFolder[] }>(res);
  return json.files ?? [];
}

export async function createFolder(name: string): Promise<DriveFolder> {
  const res = await driveFetch(`${API}/files?fields=id,name,webViewLink`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME }),
  });
  return asJson<DriveFolder>(res);
}

export async function getFolder(id: string): Promise<DriveFolder> {
  const res = await driveFetch(
    `${API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,webViewLink`,
  );
  const folder = await asJson<DriveFolder & { mimeType: string }>(res);
  if (folder.mimeType !== FOLDER_MIME) {
    throw new DriveApiError(400, "El ID indicado no corresponde a una carpeta.");
  }
  return folder;
}

export async function countFilesInFolder(folderId: string): Promise<number | null> {
  try {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false`,
      fields: "files(id)",
      pageSize: "1000",
    });
    const res = await driveFetch(`${API}/files?${params}`);
    const json = await asJson<{ files?: { id: string }[] }>(res);
    return json.files?.length ?? 0;
  } catch {
    return null;
  }
}

export async function deleteFile(fileId: string): Promise<void> {
  const res = await driveFetch(`${API}/files/${encodeURIComponent(fileId)}`, {
    method: "DELETE",
  });
  if (!res.ok && res.status !== 404) {
    throw new DriveApiError(res.status, await res.text());
  }
}

/**
 * Opens a resumable upload session. The returned URL is a single-use, unguessable
 * endpoint bound to this one file — it carries no access token, which is what
 * makes it safe to hand to the guest's browser so the bytes go straight to
 * Google instead of through our server.
 */
export async function createResumableSession(input: {
  name: string;
  mimeType: string;
  folderId: string;
  size: number;
  origin?: string;
}): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=UTF-8",
    "X-Upload-Content-Type": input.mimeType,
    "X-Upload-Content-Length": String(input.size),
  };
  // Makes Google echo the CORS headers the browser needs for the follow-up PUT.
  if (input.origin) headers.Origin = input.origin;

  const res = await driveFetch(`${UPLOAD_API}/files?uploadType=resumable&fields=id,name`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: input.name,
      mimeType: input.mimeType,
      parents: [input.folderId],
    }),
  });

  if (!res.ok) {
    throw new DriveApiError(res.status, `No se pudo iniciar la subida: ${await res.text()}`);
  }
  const location = res.headers.get("location");
  if (!location) {
    throw new DriveApiError(502, "Google no devolvió la URL de subida.");
  }
  return location;
}

/** Small files: one multipart/related request with the bytes in memory. */
export async function uploadBuffer(input: {
  name: string;
  mimeType: string;
  folderId: string;
  data: Uint8Array;
}): Promise<DriveFile> {
  const boundary = `boda${Math.random().toString(16).slice(2)}`;
  const metadata = JSON.stringify({
    name: input.name,
    mimeType: input.mimeType,
    parents: [input.folderId],
  });

  const head = new TextEncoder().encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
  );
  const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + input.data.length + tail.length);
  body.set(head, 0);
  body.set(input.data, head.length);
  body.set(tail, head.length + input.data.length);

  const res = await driveFetch(
    `${UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink,size`,
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    },
  );
  return asJson<DriveFile>(res);
}

/**
 * Large files: stream the request body straight into the resumable session so
 * the server never holds the whole photo or video in memory.
 */
export async function uploadStream(input: {
  name: string;
  mimeType: string;
  folderId: string;
  size: number;
  body: ReadableStream<Uint8Array>;
}): Promise<DriveFile> {
  const sessionUrl = await createResumableSession({
    name: input.name,
    mimeType: input.mimeType,
    folderId: input.folderId,
    size: input.size,
  });

  const res = await fetch(sessionUrl, {
    method: "PUT",
    headers: {
      "Content-Type": input.mimeType,
      "Content-Length": String(input.size),
    },
    body: input.body,
    // Node's fetch requires this when the body is a stream.
    duplex: "half",
    cache: "no-store",
  } as RequestInit & { duplex: "half" });

  if (!res.ok) {
    throw new DriveApiError(res.status, `Fallo al subir a Drive: ${await res.text()}`);
  }
  return (await res.json()) as DriveFile;
}

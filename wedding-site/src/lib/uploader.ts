"use client";

/**
 * Guest-side upload engine.
 *
 * Preferred path: the server opens a resumable Drive session per photo and the
 * browser PUTs the bytes straight to Google (no size ceiling from the hosting
 * platform, no photo ever buffered on our server, no Google token in the page).
 * If that request cannot complete — corporate proxy, blocked CORS, offline —
 * the same file is retried through /api/upload, which relays it server-side.
 */

export type UploadStatus = "pending" | "uploading" | "done" | "error";

export type UploadItem = {
  id: string;
  file: File;
  previewUrl: string | null;
  status: UploadStatus;
  progress: number;
  error?: string;
  driveFileId?: string;
};

type SessionItem = {
  index: number;
  uploadUrl?: string;
  driveName?: string;
  mimeType?: string;
  error?: string;
};

export const FRIENDLY_ERROR = "No pudimos subirla. Inténtalo de nuevo.";

const CONCURRENCY = 3;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** First bytes travel to the server so it can verify the real file type. */
async function readHead(file: File): Promise<string> {
  const buffer = await file.slice(0, 32).arrayBuffer();
  return toBase64(new Uint8Array(buffer));
}

function xhrSend(
  request: {
    method: "PUT" | "POST";
    url: string;
    body: XMLHttpRequestBodyInit;
    headers?: Record<string, string>;
  },
  onProgress: (percent: number) => void,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(request.method, request.url, true);
    for (const [key, value] of Object.entries(request.headers ?? {})) {
      xhr.setRequestHeader(key, value);
    }
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    });
    xhr.addEventListener("load", () => resolve({ status: xhr.status, body: xhr.responseText }));
    xhr.addEventListener("error", () => reject(new Error("network")));
    xhr.addEventListener("abort", () => reject(new Error("abort")));
    xhr.addEventListener("timeout", () => reject(new Error("timeout")));
    xhr.timeout = 10 * 60 * 1000;
    xhr.send(request.body);
  });
}

async function uploadDirect(
  item: UploadItem,
  session: SessionItem,
  onProgress: (percent: number) => void,
): Promise<string | undefined> {
  const result = await xhrSend(
    {
      method: "PUT",
      url: session.uploadUrl!,
      body: item.file,
      headers: { "Content-Type": session.mimeType ?? item.file.type ?? "application/octet-stream" },
    },
    onProgress,
  );
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`drive ${result.status}`);
  }
  try {
    return (JSON.parse(result.body) as { id?: string }).id;
  } catch {
    return undefined;
  }
}

async function uploadViaProxy(
  item: UploadItem,
  onProgress: (percent: number) => void,
): Promise<string | undefined> {
  const form = new FormData();
  form.append("file", item.file, item.file.name);
  const result = await xhrSend({ method: "POST", url: "/api/upload", body: form }, onProgress);

  let payload: { ok?: boolean; id?: string; error?: string } = {};
  try {
    payload = JSON.parse(result.body) as typeof payload;
  } catch {
    /* keep the friendly default */
  }
  if (result.status < 200 || result.status >= 300 || !payload.ok) {
    throw new Error(payload.error ?? FRIENDLY_ERROR);
  }
  return payload.id;
}

async function requestSessions(
  items: UploadItem[],
): Promise<{ items?: SessionItem[]; blocked?: string }> {
  const heads = await Promise.all(items.map((item) => readHead(item.file)));
  const response = await fetch("/api/upload/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      files: items.map((item, index) => ({
        name: item.file.name,
        size: item.file.size,
        type: item.file.type,
        head: heads[index],
      })),
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    items?: SessionItem[];
    error?: string;
  };

  // 4xx means the request itself was rejected (too many files, closed gallery):
  // that is a real answer, not a transport failure, so we surface it as-is.
  if (!response.ok && response.status >= 400 && response.status < 500) {
    return { blocked: payload.error ?? FRIENDLY_ERROR };
  }
  if (response.status === 503) return { blocked: payload.error ?? FRIENDLY_ERROR };
  if (!payload.ok || !payload.items) return {};
  return { items: payload.items };
}

/** Runs the whole batch, reporting progress per file as it goes. */
export async function uploadAll(
  items: UploadItem[],
  update: (id: string, patch: Partial<UploadItem>) => void,
): Promise<{ uploaded: number; failed: number; blocked?: string }> {
  const pending = items.filter((item) => item.status !== "done");
  if (pending.length === 0) return { uploaded: 0, failed: 0 };

  let sessions: SessionItem[] | undefined;
  let blocked: string | undefined;
  try {
    const result = await requestSessions(pending);
    sessions = result.items;
    blocked = result.blocked;
  } catch {
    // Network hiccup while opening sessions: everything falls back to the proxy.
  }

  if (blocked) {
    for (const item of pending) update(item.id, { status: "error", error: blocked });
    return { uploaded: 0, failed: pending.length, blocked };
  }

  const succeeded: { name: string; size: number; driveFileId?: string }[] = [];
  let uploaded = 0;
  let failed = 0;
  let cursor = 0;

  const worker = async () => {
    while (cursor < pending.length) {
      const index = cursor++;
      const item = pending[index]!;
      const session = sessions?.find((entry) => entry.index === index);
      update(item.id, { status: "uploading", progress: 0, error: undefined });
      const onProgress = (progress: number) => update(item.id, { progress });

      // A validation error from the server (wrong type, too big) is final.
      if (session?.error) {
        update(item.id, { status: "error", error: session.error, progress: 0 });
        failed += 1;
        continue;
      }

      let driveFileId: string | undefined;
      let viaProxy = false;
      try {
        if (session?.uploadUrl) {
          driveFileId = await uploadDirect(item, session, onProgress);
        } else {
          viaProxy = true;
          driveFileId = await uploadViaProxy(item, onProgress);
        }
      } catch (directError) {
        try {
          if (!viaProxy) {
            driveFileId = await uploadViaProxy(item, onProgress);
            viaProxy = true;
          } else {
            throw directError;
          }
        } catch (proxyError) {
          const message =
            proxyError instanceof Error && proxyError.message && proxyError.message.length < 120
              ? proxyError.message
              : FRIENDLY_ERROR;
          update(item.id, {
            status: "error",
            error: message.startsWith("drive") || message === "network" ? FRIENDLY_ERROR : message,
            progress: 0,
          });
          failed += 1;
          continue;
        }
      }

      update(item.id, { status: "done", progress: 100, driveFileId, error: undefined });
      uploaded += 1;
      // Proxy uploads are already counted server-side.
      if (!viaProxy) {
        succeeded.push({ name: item.file.name, size: item.file.size, driveFileId });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, pending.length) }, () => worker()),
  );

  if (succeeded.length > 0) {
    // Statistics only — a failure here must never affect the guest.
    void fetch("/api/upload/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: succeeded }),
      keepalive: true,
    }).catch(() => undefined);
  }

  return { uploaded, failed };
}

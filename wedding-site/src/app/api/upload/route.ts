import { config } from "@/lib/config";
import { uploadBuffer, uploadStream } from "@/lib/google/drive";
import { DriveNotConnectedError } from "@/lib/google/oauth";
import { guestError, json } from "@/lib/http";
import { logError } from "@/lib/log";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { getState, recordSession, recordUpload } from "@/lib/store";
import { detectType, uniqueFileName, validateSize } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Below this we buffer (simple); above it we stream straight through. */
const STREAM_THRESHOLD = 8 * 1024 * 1024;

/**
 * Proxy upload: one photo per request, guest → this route → Google Drive.
 * Used as the fallback when the browser cannot talk to Google directly, and as
 * the only path when UPLOAD_MODE=proxy.
 */
export async function POST(request: Request) {
  try {
    const state = await getState();
    if (!state.folderId) {
      return guestError(503, "La galería aún no está lista. Avísale a los novios 💌");
    }

    const limit = rateLimit(
      `upload:${clientIp(request)}`,
      config.limits.uploadsPerWindow,
      config.limits.windowMs,
    );
    if (!limit.ok) {
      return guestError(429, "¡Cuántas fotos! Espera un momento y vuelve a intentarlo.");
    }

    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength && contentLength > config.limits.maxFileBytes + 1024 * 64) {
      return guestError(413, "El archivo es demasiado grande.");
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return guestError(400, "No recibimos ninguna foto.");
    }

    const sizeError = validateSize(file.size);
    if (sizeError) return guestError(413, sizeError);

    // Sniff the real content type from the first bytes, never the extension.
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const detected = detectType(head);
    if (!detected) {
      return guestError(415, "Formato no admitido. Usa fotos o videos del carrete.");
    }

    const driveName = uniqueFileName(file.name, detected.ext);
    const uploaded =
      file.size > STREAM_THRESHOLD
        ? await uploadStream({
            name: driveName,
            mimeType: detected.mime,
            folderId: state.folderId,
            size: file.size,
            body: file.stream(),
          })
        : await uploadBuffer({
            name: driveName,
            mimeType: detected.mime,
            folderId: state.folderId,
            data: new Uint8Array(await file.arrayBuffer()),
          });

    await recordUpload({
      name: driveName,
      size: file.size,
      at: new Date().toISOString(),
      driveFileId: uploaded.id,
    });
    await recordSession(1);

    return json({ ok: true, id: uploaded.id, name: uploaded.name });
  } catch (error) {
    if (error instanceof DriveNotConnectedError) {
      await logError("upload", error);
      return guestError(503, "La galería aún no está lista. Avísale a los novios 💌");
    }
    await logError("upload", error);
    return guestError();
  }
}

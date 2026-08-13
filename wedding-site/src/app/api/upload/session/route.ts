import { config } from "@/lib/config";
import { createResumableSession } from "@/lib/google/drive";
import { DriveNotConnectedError } from "@/lib/google/oauth";
import { guestError, json } from "@/lib/http";
import { logError } from "@/lib/log";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { getState } from "@/lib/store";
import { detectType, uniqueFileName, validateSize } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RequestedFile = {
  name?: unknown;
  size?: unknown;
  type?: unknown;
  /** Base64 of the first bytes of the file, used for server-side sniffing. */
  head?: unknown;
};

/**
 * Hands the browser one resumable upload URL per photo. The URL is created by
 * the server with the organizer's credentials and grants nothing beyond writing
 * that single file into the wedding folder — no token ever reaches the guest.
 */
export async function POST(request: Request) {
  try {
    const state = await getState();
    if (!state.folderId) {
      return guestError(503, "La galería aún no está lista. Avísale a los novios 💌");
    }

    const body = (await request.json().catch(() => null)) as { files?: RequestedFile[] } | null;
    const files = Array.isArray(body?.files) ? body.files : null;
    if (!files || files.length === 0) {
      return guestError(400, "No recibimos ninguna foto.");
    }
    if (files.length > config.limits.maxFilesPerUpload) {
      return guestError(
        400,
        `Puedes subir hasta ${config.limits.maxFilesPerUpload} archivos a la vez.`,
      );
    }

    const limit = rateLimit(
      `session:${clientIp(request)}`,
      config.limits.uploadsPerWindow,
      config.limits.windowMs,
    );
    if (!limit.ok) {
      return guestError(429, "¡Cuántas fotos! Espera un momento y vuelve a intentarlo.");
    }

    const origin = request.headers.get("origin") ?? undefined;

    const items = await Promise.all(
      files.map(async (file, index) => {
        const name = typeof file.name === "string" ? file.name : "foto";
        const size = Number(file.size);

        const sizeError = validateSize(size);
        if (sizeError) return { index, error: sizeError };

        const head =
          typeof file.head === "string" ? Buffer.from(file.head, "base64") : Buffer.alloc(0);
        const detected = detectType(new Uint8Array(head));
        if (!detected) {
          return { index, error: "Formato no admitido. Usa fotos o videos del carrete." };
        }

        const driveName = uniqueFileName(name, detected.ext);
        try {
          const uploadUrl = await createResumableSession({
            name: driveName,
            mimeType: detected.mime,
            folderId: state.folderId!,
            size,
            origin,
          });
          return { index, uploadUrl, driveName, mimeType: detected.mime };
        } catch (error) {
          await logError("upload/session", error);
          return { index, error: "No pudimos preparar esta foto. Inténtalo de nuevo." };
        }
      }),
    );

    return json({ ok: true, items });
  } catch (error) {
    if (error instanceof DriveNotConnectedError) {
      await logError("upload/session", error);
      return guestError(503, "La galería aún no está lista. Avísale a los novios 💌");
    }
    await logError("upload/session", error);
    return guestError();
  }
}

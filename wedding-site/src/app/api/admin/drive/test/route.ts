import { requireAdmin } from "@/lib/admin-guard";
import { deleteFile, uploadBuffer } from "@/lib/google/drive";
import { DriveNotConnectedError } from "@/lib/google/oauth";
import { json } from "@/lib/http";
import { logError } from "@/lib/log";
import { getState } from "@/lib/store";
import { weddingTestPng } from "@/lib/test-image";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Uploads a real generated PNG into the wedding folder so the organizer can see
 * an actual file land in Drive before the wedding.
 */
export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const state = await getState();
  if (!state.folderId) {
    return json({ ok: false, error: "Primero elige o crea la carpeta de la boda." }, 400);
  }

  const body = (await request.json().catch(() => null)) as { cleanup?: boolean } | null;

  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = await uploadBuffer({
      name: `prueba-boda-${stamp}.png`,
      mimeType: "image/png",
      folderId: state.folderId,
      data: new Uint8Array(weddingTestPng()),
    });

    if (body?.cleanup) {
      await deleteFile(file.id);
      return json({ ok: true, cleaned: true, name: file.name });
    }

    return json({
      ok: true,
      name: file.name,
      id: file.id,
      link: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view`,
    });
  } catch (error) {
    if (error instanceof DriveNotConnectedError) {
      return json({ ok: false, error: "Conecta Google Drive primero." }, 400);
    }
    await logError("drive/test", error);
    return json(
      { ok: false, error: "La subida de prueba falló. Revisa la conexión con Google Drive." },
      502,
    );
  }
}

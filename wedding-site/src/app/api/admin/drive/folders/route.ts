import { requireAdmin } from "@/lib/admin-guard";
import { createFolder, getFolder, listFolders } from "@/lib/google/drive";
import { DriveNotConnectedError } from "@/lib/google/oauth";
import { json } from "@/lib/http";
import { logError } from "@/lib/log";
import { updateState } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Folders this app can write into (with `drive.file`, the ones it created). */
export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    return json({ ok: true, folders: await listFolders() });
  } catch (error) {
    if (error instanceof DriveNotConnectedError) {
      return json({ ok: false, error: "Conecta Google Drive primero." }, 400);
    }
    await logError("drive/folders", error);
    return json({ ok: false, error: "No pudimos leer las carpetas de Drive." }, 502);
  }
}

/** Creates a new wedding folder, or selects one by id. */
export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as {
    action?: string;
    name?: string;
    id?: string;
  } | null;

  try {
    if (body?.action === "create") {
      const name = (body.name ?? "").trim() || "Fotos de la Boda — Paula & Alejandro";
      const folder = await createFolder(name);
      await updateState((state) => {
        state.folderId = folder.id;
        state.folderName = folder.name;
        return state;
      });
      return json({ ok: true, folder });
    }

    if (body?.action === "select" && body.id) {
      const folder = await getFolder(body.id.trim());
      await updateState((state) => {
        state.folderId = folder.id;
        state.folderName = folder.name;
        return state;
      });
      return json({ ok: true, folder });
    }

    return json({ ok: false, error: "Acción no válida." }, 400);
  } catch (error) {
    if (error instanceof DriveNotConnectedError) {
      return json({ ok: false, error: "Conecta Google Drive primero." }, 400);
    }
    await logError("drive/folder", error);
    return json(
      {
        ok: false,
        error:
          "No pudimos usar esa carpeta. Con el permiso mínimo (drive.file) solo se pueden " +
          "usar carpetas creadas desde esta web.",
      },
      502,
    );
  }
}

import { requireAdmin } from "@/lib/admin-guard";
import { assertConfigured, config, redirectUri, siteUrl } from "@/lib/config";
import { countFilesInFolder, getAccountInfo } from "@/lib/google/drive";
import { SCOPE } from "@/lib/google/oauth";
import { json } from "@/lib/http";
import { getRefreshToken, getState } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;

  const state = await getState();
  const hasToken = Boolean(await getRefreshToken());

  let account: Awaited<ReturnType<typeof getAccountInfo>> | null = null;
  let connectionError: string | null = null;
  let filesInFolder: number | null = null;

  if (hasToken) {
    try {
      account = await getAccountInfo();
      if (state.folderId) filesInFolder = await countFilesInFolder(state.folderId);
    } catch (error) {
      connectionError = error instanceof Error ? error.message : String(error);
    }
  }

  return json({
    ok: true,
    connected: hasToken && !connectionError,
    connectionError,
    account,
    email: account?.email ?? state.connectedEmail ?? null,
    connectedAt: state.connectedAt ?? null,
    folder: state.folderId
      ? { id: state.folderId, name: state.folderName ?? "Carpeta de la boda" }
      : null,
    filesInFolder,
    stats: state.stats,
    siteUrl: siteUrl(),
    redirectUri: redirectUri(),
    scope: SCOPE,
    uploadMode: config.uploadMode,
    limits: {
      maxFileMb: Math.round(config.limits.maxFileBytes / (1024 * 1024)),
      maxFiles: config.limits.maxFilesPerUpload,
    },
    missingEnv: assertConfigured(),
    storage: config.redis.url ? "redis" : "file",
    folderFromEnv: Boolean(config.google.folderId),
    tokenFromEnv: Boolean(config.google.refreshToken),
  });
}

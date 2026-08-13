import { requireAdmin } from "@/lib/admin-guard";
import { config } from "@/lib/config";
import { json } from "@/lib/http";
import { getRefreshToken, getState } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Shows the refresh token to the signed-in administrator so it can be pasted
 * into GOOGLE_REFRESH_TOKEN on a serverless host, where the disk is wiped on
 * every deploy. Admin-only, never cached, never sent to a guest page.
 */
export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;

  const token = await getRefreshToken();
  const state = await getState();

  return json({
    ok: true,
    refreshToken: token,
    folderId: state.folderId ?? null,
    folderName: state.folderName ?? null,
    alreadyInEnv: Boolean(config.google.refreshToken),
  });
}

import { requireAdmin } from "@/lib/admin-guard";
import { config } from "@/lib/config";
import { resetTokenCache } from "@/lib/google/oauth";
import { json } from "@/lib/http";
import { logError } from "@/lib/log";
import { clearConnection, getRefreshToken } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const denied = await requireAdmin();
  if (denied) return denied;

  const token = await getRefreshToken();
  if (token && !config.google.refreshToken) {
    try {
      // Revoke at Google so the grant disappears from the organizer's account.
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        cache: "no-store",
      });
    } catch (error) {
      await logError("drive/disconnect", error);
    }
  }

  resetTokenCache();
  await clearConnection();

  return json({
    ok: true,
    warning: config.google.refreshToken
      ? "El token sigue definido en la variable GOOGLE_REFRESH_TOKEN: elimínala también."
      : undefined,
  });
}

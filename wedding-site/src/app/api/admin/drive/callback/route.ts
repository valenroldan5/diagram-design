import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { siteUrl } from "@/lib/config";
import { timingSafeEqual } from "@/lib/crypto";
import { getAccountInfo } from "@/lib/google/drive";
import { exchangeCode, resetTokenCache } from "@/lib/google/oauth";
import { logError } from "@/lib/log";
import { saveConnection } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const back = (params: Record<string, string>) =>
  NextResponse.redirect(`${siteUrl()}/admin?${new URLSearchParams(params)}`, {
    headers: { "Cache-Control": "no-store" },
  });

export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const url = new URL(request.url);
  const error = url.searchParams.get("error");
  if (error) return back({ error: "google", detail: error });

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const store = await cookies();
  const expected = store.get("boda_oauth_state")?.value;
  store.delete("boda_oauth_state");

  if (!code || !state || !expected || !timingSafeEqual(state, expected)) {
    return back({ error: "state" });
  }

  try {
    const tokens = await exchangeCode(code);
    if (!tokens.refresh_token) {
      // Google only returns it on first consent; prompt=consent should prevent this.
      return back({ error: "refresh" });
    }
    resetTokenCache();
    await saveConnection({ refreshToken: tokens.refresh_token });

    let email: string | undefined;
    try {
      email = (await getAccountInfo()).email;
    } catch {
      // Non-fatal: the connection works even if we cannot read the profile.
    }
    if (email) await saveConnection({ email });

    return back({ connected: "1" });
  } catch (err) {
    await logError("drive/callback", err);
    return back({ error: "oauth" });
  }
}

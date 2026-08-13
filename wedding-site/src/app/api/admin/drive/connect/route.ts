import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { assertConfigured } from "@/lib/config";
import { randomId } from "@/lib/crypto";
import { buildAuthUrl } from "@/lib/google/oauth";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts the OAuth dance. Only the admin can reach it. */
export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;

  const missing = assertConfigured();
  if (missing.includes("GOOGLE_CLIENT_ID") || missing.includes("GOOGLE_CLIENT_SECRET")) {
    return json(
      { ok: false, error: `Faltan variables de entorno: ${missing.join(", ")}` },
      500,
    );
  }

  // One-time state value, echoed back by Google and checked in the callback.
  const state = randomId(16);
  const store = await cookies();
  store.set("boda_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  return NextResponse.redirect(buildAuthUrl(state), {
    headers: { "Cache-Control": "no-store" },
  });
}

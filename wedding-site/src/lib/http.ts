import { NextResponse } from "next/server";

export const GUEST_ERROR = "No pudimos subir algunas fotos. Inténtalo nuevamente.";

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function guestError(status = 500, message = GUEST_ERROR): NextResponse {
  return json({ ok: false, error: message }, status);
}

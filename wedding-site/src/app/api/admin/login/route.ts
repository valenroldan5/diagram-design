import { assertConfigured } from "@/lib/config";
import { json } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { createAdminSession, passwordMatches } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const missing = assertConfigured();
  if (missing.includes("ADMIN_PASSWORD") || missing.includes("SESSION_SECRET")) {
    return json(
      { ok: false, error: "Falta configurar ADMIN_PASSWORD y SESSION_SECRET en el servidor." },
      500,
    );
  }

  // Brute-force brake: 8 attempts per IP every 15 minutes.
  const limit = rateLimit(`login:${clientIp(request)}`, 8, 15 * 60 * 1000);
  if (!limit.ok) {
    return json(
      { ok: false, error: "Demasiados intentos. Espera unos minutos." },
      429,
    );
  }

  const body = (await request.json().catch(() => null)) as { password?: string } | null;
  if (!body?.password || !passwordMatches(body.password)) {
    return json({ ok: false, error: "Contraseña incorrecta." }, 401);
  }

  await createAdminSession();
  return json({ ok: true });
}

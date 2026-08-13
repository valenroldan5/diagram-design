import { json } from "./http";
import { isAdmin } from "./session";

/** Every /api/admin route starts with this. Guests get a flat 401. */
export async function requireAdmin(): Promise<Response | null> {
  if (await isAdmin()) return null;
  return json({ ok: false, error: "No autorizado." }, 401);
}

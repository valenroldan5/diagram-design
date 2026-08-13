import { json } from "@/lib/http";
import { destroyAdminSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  await destroyAdminSession();
  return json({ ok: true });
}

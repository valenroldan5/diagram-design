import { config } from "@/lib/config";
import { json } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { recordSession, recordUpload } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Reported = { name?: unknown; size?: unknown; driveFileId?: unknown };

/** Bookkeeping only: the browser tells us which direct uploads succeeded. */
export async function POST(request: Request) {
  const limit = rateLimit(
    `complete:${clientIp(request)}`,
    config.limits.uploadsPerWindow,
    config.limits.windowMs,
  );
  if (!limit.ok) return json({ ok: true });

  const body = (await request.json().catch(() => null)) as { files?: Reported[] } | null;
  const files = Array.isArray(body?.files)
    ? body.files.slice(0, config.limits.maxFilesPerUpload)
    : [];

  for (const file of files) {
    const size = Number(file.size);
    await recordUpload({
      name: typeof file.name === "string" ? file.name.slice(0, 120) : "foto",
      size: Number.isFinite(size) && size > 0 ? Math.min(size, config.limits.maxFileBytes) : 0,
      at: new Date().toISOString(),
      driveFileId: typeof file.driveFileId === "string" ? file.driveFileId : undefined,
    });
  }
  if (files.length > 0) await recordSession(files.length);

  return json({ ok: true });
}

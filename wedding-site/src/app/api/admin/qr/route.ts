import QRCode from "qrcode";
import { requireAdmin } from "@/lib/admin-guard";
import { siteUrl } from "@/lib/config";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INK = "#3b302a";
const PAPER = "#ffffff";

/**
 * The QR always encodes the public guest URL (never /admin) taken from
 * NEXT_PUBLIC_SITE_URL, so printed codes keep working after deployment.
 */
export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "svg" ? "svg" : "png";
  const size = Math.min(Math.max(Number(url.searchParams.get("size")) || 1024, 256), 4096);
  const monogram = url.searchParams.get("monogram") === "1";
  const download = url.searchParams.get("download") === "1";
  const target = siteUrl();

  // Level H keeps ~30% redundancy, which is what makes a centre monogram safe.
  const options = {
    errorCorrectionLevel: "H" as const,
    margin: 2,
    color: { dark: INK, light: PAPER },
  };

  if (format === "svg") {
    let svg = await QRCode.toString(target, { ...options, type: "svg", width: size });
    if (monogram) svg = withMonogram(svg, size);
    return new Response(svg, {
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-store",
        ...(download
          ? { "Content-Disposition": 'attachment; filename="qr-boda-paula-alejandro.svg"' }
          : {}),
      },
    });
  }

  const buffer = await QRCode.toBuffer(target, { ...options, type: "png", width: size });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
      ...(download
        ? {
            "Content-Disposition": `attachment; filename="qr-boda-paula-alejandro-${size}.png"`,
          }
        : {}),
    },
  });
}

/** Small "P & A" badge over the centre of the code, sized to stay scannable. */
function withMonogram(svg: string, size: number): string {
  const box = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) /)?.[1];
  const unit = box ? Number(box) : size;
  const r = unit * 0.085;
  const c = unit / 2;
  const badge =
    `<circle cx="${c}" cy="${c}" r="${r * 1.18}" fill="${PAPER}"/>` +
    `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${INK}" stroke-width="${unit * 0.006}"/>` +
    `<text x="${c}" y="${c}" fill="${INK}" shape-rendering="auto" ` +
    `font-family="Georgia, 'Times New Roman', serif" ` +
    `font-size="${r * 0.78}" text-anchor="middle" dominant-baseline="central">P&#38;A</text>`;
  return svg.replace("</svg>", `${badge}</svg>`);
}

/** Handy for the dashboard: returns the URL the QR points at. */
export async function POST() {
  const denied = await requireAdmin();
  if (denied) return denied;
  return json({ ok: true, url: siteUrl() });
}

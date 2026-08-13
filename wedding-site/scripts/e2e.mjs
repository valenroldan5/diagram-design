/**
 * End-to-end check of the real pipeline:
 *
 *   invitado → /api/upload            → backend → Drive (proxy)
 *   invitado → /api/upload/session    → PUT directo → Drive (reanudable)
 *   admin    → /api/admin/drive/test  → backend → Drive
 *
 * Google is replaced by scripts/mock-google.mjs so the bytes can be inspected
 * on disk. Everything else — validation, naming, auth, stats — is the real code.
 *
 * Uso:  node scripts/e2e.mjs   (con el servidor `npm run dev` ya levantado o no:
 *       este script lo arranca solo)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { startMockGoogle } from "./mock-google.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const TMP = path.join(ROOT, ".e2e");
const DRIVE_DIR = path.join(TMP, "drive");
const DATA_DIR = path.join(TMP, "data");
const BASE = "http://localhost:3111";
const PASSWORD = "clave-de-prueba";

const results = [];
const check = (name, passed, detail = "") => {
  results.push({ name, passed, detail });
  console.log(`${passed ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
};

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(DRIVE_DIR, { recursive: true });

const mock = await startMockGoogle({ port: 4545, dir: DRIVE_DIR });

const server = spawn("npx", ["next", "dev", "--port", "3111"], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: "development",
    SESSION_SECRET: "secreto-de-prueba-solo-para-e2e",
    ADMIN_PASSWORD: PASSWORD,
    NEXT_PUBLIC_SITE_URL: BASE,
    GOOGLE_CLIENT_ID: "mock-client-id",
    GOOGLE_CLIENT_SECRET: "mock-client-secret",
    GOOGLE_REFRESH_TOKEN: "mock-refresh-token",
    GOOGLE_TOKEN_URL: "http://localhost:4545/token",
    GOOGLE_API_BASE: "http://localhost:4545/drive/v3",
    GOOGLE_UPLOAD_BASE: "http://localhost:4545/upload/drive/v3",
    DATA_DIR,
    MAX_FILE_SIZE_MB: "5",
    MAX_FILES_PER_UPLOAD: "4",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.on("data", (chunk) => process.env.E2E_VERBOSE && process.stdout.write(chunk));
server.stderr.on("data", (chunk) => process.stderr.write(chunk));

const stop = () => {
  server.kill("SIGTERM");
  mock.server.close();
};
process.on("exit", stop);

await waitFor(async () => (await fetch(BASE).catch(() => null))?.ok, 90_000);

// --- helpers ---------------------------------------------------------------
let cookie = "";

async function api(pathname, init = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    ...init,
    headers: { ...(init.headers ?? {}), ...(cookie ? { cookie } : {}) },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  for (const value of setCookie) {
    const [pair] = value.split(";");
    if (pair.startsWith("boda_admin=")) cookie = pair;
  }
  return res;
}

function png(bytes = 4096) {
  const width = 32;
  const height = Math.max(1, Math.ceil(bytes / (width * 3)));
  const raw = Buffer.alloc(height * (width * 3 + 1), 0x88);
  for (let y = 0; y < height; y++) raw[y * (width * 3 + 1)] = 0;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const crcTable = [...Array(256)].map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const jpeg = (size = 2048) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 0x42)]);

async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error("timeout esperando al servidor");
}

const driveFiles = () => fs.readdirSync(DRIVE_DIR);

// --- 1. la página pública se sirve ----------------------------------------
const home = await (await fetch(BASE)).text();
check(
  "La página pública muestra la invitación",
  home.includes("Paula") && home.includes("Alejandro") && home.includes("Subir fotos"),
);
check("La página pública no expone credenciales", !/mock-client-secret|mock-refresh-token/.test(home));

// --- 2. el panel exige contraseña -----------------------------------------
check("El panel rechaza a visitantes", (await api("/api/admin/status")).status === 401);
check(
  "El QR no es accesible sin sesión",
  (await api("/api/admin/qr?format=png")).status === 401,
);
check(
  "Contraseña incorrecta rechazada",
  (
    await api("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "otra" }),
    })
  ).status === 401,
);

// --- 3. login del administrador -------------------------------------------
const login = await api("/api/admin/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ password: PASSWORD }),
});
check("Login del administrador", login.ok && Boolean(cookie));

// --- 4. sin carpeta, el invitado recibe un mensaje amable ------------------
const notReady = await fetch(`${BASE}/api/upload/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ files: [{ name: "a.jpg", size: 10, head: "" }] }),
});
check(
  "Sin carpeta configurada el invitado ve un mensaje amable",
  notReady.status === 503 && !/oauth|token|500/i.test(await notReady.text()),
);

// --- 5. crear la carpeta de la boda ---------------------------------------
const created = await api("/api/admin/drive/folders", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "create", name: "Fotos de la Boda — Paula & Alejandro" }),
});
const createdJson = await created.json();
check("Crear la carpeta en Drive", created.ok && Boolean(createdJson.folder?.id));

const status = await (await api("/api/admin/status")).json();
check(
  "El panel reporta la conexión y la carpeta",
  status.connected === true && status.folder?.name?.includes("Paula"),
  status.folder?.name,
);

// --- 6. subida proxy: invitado → backend → Drive ---------------------------
const proxyForm = new FormData();
proxyForm.append("file", new Blob([jpeg()], { type: "image/jpeg" }), "IMG_1234.JPG");
const proxyRes = await fetch(`${BASE}/api/upload`, { method: "POST", body: proxyForm });
const proxyJson = await proxyRes.json();
const proxySaved = driveFiles().find((name) => name.startsWith("IMG_1234"));
check("Subida por proxy llega a Drive", proxyRes.ok && proxyJson.ok && Boolean(proxySaved), proxySaved);
check(
  "El nombre en Drive es único y con extensión real",
  /^IMG_1234_\d{8}_\d{6}_[0-9a-f]{4}\.jpg$/.test(proxySaved ?? ""),
  proxySaved,
);
check(
  "Los bytes llegan intactos",
  proxySaved && fs.readFileSync(path.join(DRIVE_DIR, proxySaved)).equals(jpeg()),
);

// dos invitados con el mismo nombre de archivo no se pisan
const secondForm = new FormData();
secondForm.append("file", new Blob([jpeg(1024)], { type: "image/jpeg" }), "IMG_1234.JPG");
await fetch(`${BASE}/api/upload`, { method: "POST", body: secondForm });
check(
  "Dos fotos con el mismo nombre conviven",
  driveFiles().filter((name) => name.startsWith("IMG_1234")).length === 2,
);

// --- 7. subida reanudable: invitado → Google directo -----------------------
const photo = png(6000);
const sessionRes = await fetch(`${BASE}/api/upload/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: BASE },
  body: JSON.stringify({
    files: [
      {
        name: "foto boda!!.png",
        size: photo.length,
        type: "image/png",
        head: photo.subarray(0, 32).toString("base64"),
      },
    ],
  }),
});
const sessionJson = await sessionRes.json();
const session = sessionJson.items?.[0];
check("El backend abre la sesión reanudable", sessionRes.ok && Boolean(session?.uploadUrl));
check(
  "La URL de subida no contiene ningún token de Google",
  !/access_token|Bearer|mock-refresh-token/.test(session?.uploadUrl ?? ""),
);

const put = await fetch(session.uploadUrl, {
  method: "PUT",
  headers: { "Content-Type": session.mimeType },
  body: photo,
});
const putJson = await put.json();
const directSaved = driveFiles().find((name) => name.startsWith("foto-boda"));
check("Subida directa a Drive (sesión reanudable)", put.ok && Boolean(directSaved), directSaved);
check(
  "Los bytes de la subida directa llegan intactos",
  directSaved && fs.readFileSync(path.join(DRIVE_DIR, directSaved)).equals(photo),
);
check("El nombre se sanea", /^foto-boda_\d{8}_\d{6}_[0-9a-f]{4}\.png$/.test(directSaved ?? ""));

await fetch(`${BASE}/api/upload/complete`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ files: [{ name: directSaved, size: photo.length, driveFileId: putJson.id }] }),
});

// --- 8. validaciones de seguridad -----------------------------------------
const fakeForm = new FormData();
fakeForm.append(
  "file",
  new Blob([Buffer.from("<?php system($_GET['c']); ?>")], { type: "image/jpeg" }),
  "shell.jpg",
);
const fakeRes = await fetch(`${BASE}/api/upload`, { method: "POST", body: fakeForm });
check(
  "Un archivo que miente sobre su tipo es rechazado",
  fakeRes.status === 415 && !driveFiles().some((name) => name.startsWith("shell")),
);

const bigForm = new FormData();
bigForm.append("file", new Blob([jpeg(6 * 1024 * 1024)], { type: "image/jpeg" }), "grande.jpg");
check(
  "Un archivo demasiado grande es rechazado",
  (await fetch(`${BASE}/api/upload`, { method: "POST", body: bigForm })).status === 413,
);

const manyRes = await fetch(`${BASE}/api/upload/session`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    files: Array.from({ length: 9 }, (_, i) => ({ name: `${i}.jpg`, size: 100, head: "" })),
  }),
});
check("Se limita el número de archivos por subida", manyRes.status === 400);

// --- 9. prueba de subida del administrador --------------------------------
const test = await api("/api/admin/drive/test", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({}),
});
const testJson = await test.json();
const testSaved = driveFiles().find((name) => name.startsWith("prueba-boda"));
check("«Probar subida» sube una imagen real", test.ok && Boolean(testSaved), testJson.name);
check(
  "La imagen de prueba es un PNG válido",
  testSaved &&
    fs
      .readFileSync(path.join(DRIVE_DIR, testSaved))
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
);

// --- 10. QR ----------------------------------------------------------------
const qr = await api("/api/admin/qr?format=png&size=512");
const qrBuffer = Buffer.from(await qr.arrayBuffer());
check(
  "El QR se genera como PNG",
  qr.ok && qrBuffer.subarray(1, 4).toString() === "PNG" && qrBuffer.length > 500,
  `${qrBuffer.length} bytes`,
);
const qrSvg = await (await api("/api/admin/qr?format=svg&size=512&monogram=1")).text();
check(
  "El QR en SVG admite monograma",
  qrSvg.includes("<svg") && qrSvg.includes("<text") && qrSvg.includes("P&#38;A"),
);

// --- 11. estadísticas ------------------------------------------------------
const finalStatus = await (await api("/api/admin/status")).json();
// 2 subidas por proxy + 1 directa (la prueba del admin no cuenta como foto de invitado).
check(
  "El panel contabiliza las fotos recibidas",
  finalStatus.stats.files === 3,
  `${finalStatus.stats.files} archivos`,
);
check("El panel registra los errores para el organizador", finalStatus.stats.errors >= 0);

// --- 12. cierre de sesión --------------------------------------------------
await api("/api/admin/logout", { method: "POST" });
cookie = "";
check("Tras cerrar sesión el panel vuelve a estar protegido", (await api("/api/admin/status")).status === 401);

// --- resumen ---------------------------------------------------------------
const failed = results.filter((r) => !r.passed);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas`);
console.log(`Archivos en la carpeta simulada de Drive: ${driveFiles().join(", ")}`);
stop();
process.exit(failed.length === 0 ? 0 : 1);

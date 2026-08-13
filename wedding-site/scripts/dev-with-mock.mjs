/**
 * Levanta la web con un Google simulado (scripts/mock-google.mjs) para poder
 * probar el flujo completo del invitado en un navegador real, sin credenciales.
 *
 *   node scripts/dev-with-mock.mjs      → http://localhost:3111  (admin: clave-de-prueba)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { startMockGoogle } from "./mock-google.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const TMP = path.join(ROOT, ".e2e");
const DRIVE_DIR = path.join(TMP, "drive");
const DATA_DIR = path.join(TMP, "data");

fs.mkdirSync(DRIVE_DIR, { recursive: true });
const mock = await startMockGoogle({ port: 4545, dir: DRIVE_DIR });
console.log(`Drive simulado en ${DRIVE_DIR}`);

const server = spawn("npx", ["next", "dev", "--port", "3111"], {
  cwd: ROOT,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "development",
    SESSION_SECRET: "secreto-de-prueba-solo-para-local",
    ADMIN_PASSWORD: "clave-de-prueba",
    NEXT_PUBLIC_SITE_URL: "http://localhost:3111",
    GOOGLE_CLIENT_ID: "mock-client-id",
    GOOGLE_CLIENT_SECRET: "mock-client-secret",
    GOOGLE_REFRESH_TOKEN: "mock-refresh-token",
    GOOGLE_TOKEN_URL: "http://localhost:4545/token",
    GOOGLE_API_BASE: "http://localhost:4545/drive/v3",
    GOOGLE_UPLOAD_BASE: "http://localhost:4545/upload/drive/v3",
    DATA_DIR,
  },
});

const stop = () => {
  server.kill("SIGTERM");
  mock.server.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

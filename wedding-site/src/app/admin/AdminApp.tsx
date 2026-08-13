"use client";

import { useCallback, useEffect, useState } from "react";

type Status = {
  ok: boolean;
  connected: boolean;
  connectionError: string | null;
  account: { email?: string; displayName?: string; usedBytes?: number; limitBytes?: number } | null;
  email: string | null;
  connectedAt: string | null;
  folder: { id: string; name: string } | null;
  filesInFolder: number | null;
  stats: {
    uploadSessions: number;
    files: number;
    bytes: number;
    errors: number;
    lastUploadAt?: string;
    lastErrorAt?: string;
    lastErrorMessage?: string;
    recent: { name: string; size: number; at: string }[];
  };
  siteUrl: string;
  redirectUri: string;
  scope: string;
  uploadMode: string;
  limits: { maxFileMb: number; maxFiles: number };
  missingEnv: string[];
  storage: string;
  folderFromEnv: boolean;
  tokenFromEnv: boolean;
};

const card =
  "rounded-3xl border border-beige/70 bg-cream/80 p-6 shadow-[0_18px_45px_-34px_rgba(59,48,42,0.5)]";
const label = "text-[0.62rem] uppercase tracking-[0.28em] text-ink-muted";
const primaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-ink px-6 text-[0.7rem] uppercase tracking-[0.22em] text-cream transition hover:bg-rose-deep disabled:opacity-50";
const ghostButton =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-beige px-5 text-[0.7rem] uppercase tracking-[0.22em] text-ink transition hover:border-rose hover:text-rose-deep disabled:opacity-50";
const input =
  "w-full rounded-2xl border border-beige bg-white/70 px-4 py-3 text-sm text-ink outline-none transition focus:border-rose";

export function AdminApp() {
  const [status, setStatus] = useState<Status | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/status", { cache: "no-store" });
    if (res.status === 401) {
      setAuthed(false);
      return;
    }
    setAuthed(true);
    setStatus((await res.json()) as Status);
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected")) setMessage("Google Drive conectado ✓");
    if (params.get("error")) {
      setMessage(
        params.get("error") === "refresh"
          ? "Google no devolvió un refresh token. Revoca el acceso en tu cuenta de Google y vuelve a conectar."
          : "No se pudo completar la conexión con Google. Inténtalo de nuevo.",
      );
    }
    if (params.size > 0) window.history.replaceState({}, "", "/admin");
  }, [load]);

  if (authed === null) {
    return <Shell><p className="text-center text-sm text-ink-muted">Cargando…</p></Shell>;
  }

  if (!authed) {
    return <Login onSuccess={() => void load()} />;
  }

  return (
    <Shell>
      <header className="mb-8 text-center">
        <p className={label}>Panel privado</p>
        <h1 className="mt-2 font-display text-4xl text-ink">Boda de Paula y Alejandro</h1>
      </header>

      {message && (
        <p className="mb-6 rounded-2xl bg-blush/60 px-4 py-3 text-center text-sm text-rose-deep">
          {message}
        </p>
      )}

      {status && (
        <div className="space-y-6">
          {status.missingEnv.length > 0 && (
            <div className={`${card} border-rose/50`}>
              <h2 className="font-display text-2xl text-ink">Falta configuración</h2>
              <p className="mt-2 text-sm text-ink-soft">
                Define estas variables de entorno y reinicia el servidor:{" "}
                <code className="text-rose-deep">{status.missingEnv.join(", ")}</code>
              </p>
            </div>
          )}

          <DriveCard status={status} reload={load} setMessage={setMessage} />
          <FolderCard status={status} reload={load} setMessage={setMessage} />
          <TestCard status={status} setMessage={setMessage} reload={load} />
          <StatsCard status={status} />
          <QrCard status={status} />
          <TokenCard status={status} />

          <div className="flex justify-center pt-2">
            <button
              type="button"
              className={ghostButton}
              onClick={async () => {
                await fetch("/api/admin/logout", { method: "POST" });
                setAuthed(false);
                setStatus(null);
              }}
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-2xl px-5 py-12 sm:py-16">{children}</main>;
}

function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Shell>
      <div className="mx-auto max-w-sm">
        <header className="mb-8 text-center">
          <p className={label}>Acceso privado</p>
          <h1 className="mt-3 font-display text-4xl text-ink">Panel de la boda</h1>
        </header>
        <form
          className={`${card} space-y-4`}
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            const res = await fetch("/api/admin/login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ password }),
            });
            const data = (await res.json()) as { ok?: boolean; error?: string };
            setBusy(false);
            if (data.ok) onSuccess();
            else setError(data.error ?? "No se pudo iniciar sesión.");
          }}
        >
          <label className="block">
            <span className={label}>Contraseña</span>
            <input
              type="password"
              autoComplete="current-password"
              className={`${input} mt-2`}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && <p className="text-sm text-rose-deep">{error}</p>}
          <button type="submit" className={`${primaryButton} w-full`} disabled={busy}>
            {busy ? "Entrando…" : "Entrar"}
          </button>
        </form>
      </div>
    </Shell>
  );
}

function DriveCard({
  status,
  reload,
  setMessage,
}: {
  status: Status;
  reload: () => Promise<void>;
  setMessage: (value: string | null) => void;
}) {
  return (
    <section className={card}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className={label}>Google Drive</p>
          <h2 className="mt-2 font-display text-2xl text-ink">
            {status.connected ? "Conectado ✓" : "Sin conectar"}
          </h2>
          {status.email && <p className="mt-1 text-sm text-ink-soft">{status.email}</p>}
          {status.connectionError && (
            <p className="mt-2 text-sm text-rose-deep">{status.connectionError}</p>
          )}
        </div>
        <span
          className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
            status.connected ? "bg-emerald-500" : "bg-beige"
          }`}
          aria-hidden="true"
        />
      </div>

      <dl className="mt-4 space-y-1 text-[0.72rem] text-ink-muted">
        <div className="flex gap-2">
          <dt>Permiso solicitado:</dt>
          <dd className="truncate">{status.scope.split("/").pop()}</dd>
        </div>
        <div className="flex gap-2">
          <dt>Redirect URI:</dt>
          <dd className="truncate">{status.redirectUri}</dd>
        </div>
        <div className="flex gap-2">
          <dt>Almacenamiento de configuración:</dt>
          <dd>{status.storage === "redis" ? "Redis" : "archivo local"}</dd>
        </div>
      </dl>

      <div className="mt-5 flex flex-wrap gap-3">
        <a className={primaryButton} href="/api/admin/drive/connect">
          {status.connected ? "Reconectar Google Drive" : "Conectar Google Drive"}
        </a>
        {status.connected && (
          <button
            type="button"
            className={ghostButton}
            onClick={async () => {
              if (!confirm("¿Desconectar Google Drive? Los invitados no podrán subir fotos.")) {
                return;
              }
              const res = await fetch("/api/admin/drive/disconnect", { method: "POST" });
              const data = (await res.json()) as { warning?: string };
              setMessage(data.warning ?? "Google Drive desconectado.");
              await reload();
            }}
          >
            Desconectar
          </button>
        )}
      </div>
    </section>
  );
}

function FolderCard({
  status,
  reload,
  setMessage,
}: {
  status: Status;
  reload: () => Promise<void>;
  setMessage: (value: string | null) => void;
}) {
  const [folders, setFolders] = useState<{ id: string; name: string }[] | null>(null);
  const [name, setName] = useState("Fotos de la Boda — Paula & Alejandro");
  const [manualId, setManualId] = useState("");
  const [busy, setBusy] = useState(false);

  const post = async (body: Record<string, string>) => {
    setBusy(true);
    const res = await fetch("/api/admin/drive/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    setBusy(false);
    setMessage(data.ok ? "Carpeta guardada ✓" : (data.error ?? "No se pudo guardar la carpeta."));
    if (data.ok) await reload();
  };

  return (
    <section className={card}>
      <p className={label}>Carpeta de destino</p>
      <h2 className="mt-2 font-display text-2xl text-ink">
        {status.folder ? status.folder.name : "Sin carpeta seleccionada"}
      </h2>
      {status.folder && (
        <p className="mt-1 break-all text-[0.72rem] text-ink-muted">
          ID: {status.folder.id}
          {status.folderFromEnv && " (fijada por GOOGLE_DRIVE_FOLDER_ID)"}
        </p>
      )}
      {status.filesInFolder !== null && (
        <p className="mt-1 text-sm text-ink-soft">{status.filesInFolder} archivo(s) en la carpeta</p>
      )}

      <div className="mt-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className={input}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label="Nombre de la nueva carpeta"
          />
          <button
            type="button"
            className={primaryButton}
            disabled={busy || !status.connected}
            onClick={() => post({ action: "create", name })}
          >
            Crear carpeta
          </button>
        </div>

        <div>
          <button
            type="button"
            className={ghostButton}
            disabled={!status.connected}
            onClick={async () => {
              const res = await fetch("/api/admin/drive/folders");
              const data = (await res.json()) as {
                ok?: boolean;
                folders?: { id: string; name: string }[];
                error?: string;
              };
              if (data.ok) setFolders(data.folders ?? []);
              else setMessage(data.error ?? "No se pudieron leer las carpetas.");
            }}
          >
            Ver carpetas disponibles
          </button>

          {folders && (
            <ul className="mt-3 space-y-2">
              {folders.length === 0 && (
                <li className="text-sm text-ink-muted">
                  Todavía no hay carpetas creadas desde esta web.
                </li>
              )}
              {folders.map((folder) => (
                <li key={folder.id} className="flex items-center justify-between gap-3">
                  <span className="truncate text-sm text-ink">{folder.name}</span>
                  <button
                    type="button"
                    className={ghostButton}
                    disabled={busy}
                    onClick={() => post({ action: "select", id: folder.id })}
                  >
                    Usar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <details className="rounded-2xl bg-ivory/70 p-4">
          <summary className="cursor-pointer text-sm text-ink-soft">
            Usar una carpeta existente por ID
          </summary>
          <p className="mt-2 text-[0.72rem] leading-relaxed text-ink-muted">
            Con el permiso mínimo <code>drive.file</code> solo se puede escribir en carpetas creadas
            por esta web. Para usar una carpeta anterior, define{" "}
            <code>GOOGLE_OAUTH_SCOPE=https://www.googleapis.com/auth/drive</code> y vuelve a
            conectar.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              className={input}
              placeholder="ID de la carpeta"
              value={manualId}
              onChange={(event) => setManualId(event.target.value)}
              aria-label="ID de carpeta de Google Drive"
            />
            <button
              type="button"
              className={ghostButton}
              disabled={busy || !manualId.trim()}
              onClick={() => post({ action: "select", id: manualId })}
            >
              Guardar
            </button>
          </div>
        </details>
      </div>
    </section>
  );
}

function TestCard({
  status,
  setMessage,
  reload,
}: {
  status: Status;
  setMessage: (value: string | null) => void;
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  return (
    <section className={card}>
      <p className={label}>Verificación</p>
      <h2 className="mt-2 font-display text-2xl text-ink">Probar subida</h2>
      <p className="mt-2 text-sm text-ink-soft">
        Sube una imagen real de prueba a la carpeta para comprobar el circuito completo antes de la
        boda.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className={primaryButton}
          disabled={busy || !status.connected || !status.folder}
          onClick={async () => {
            setBusy(true);
            setLink(null);
            const res = await fetch("/api/admin/drive/test", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({}),
            });
            const data = (await res.json()) as { ok?: boolean; link?: string; error?: string };
            setBusy(false);
            setMessage(data.ok ? "Imagen de prueba subida ✓" : (data.error ?? "Falló la prueba."));
            if (data.link) setLink(data.link);
            await reload();
          }}
        >
          {busy ? "Subiendo…" : "Probar subida"}
        </button>
        {link && (
          <a className={ghostButton} href={link} target="_blank" rel="noreferrer">
            Ver en Drive
          </a>
        )}
      </div>
    </section>
  );
}

function StatsCard({ status }: { status: Status }) {
  const mb = (status.stats.bytes / (1024 * 1024)).toFixed(1);
  return (
    <section className={card}>
      <p className={label}>Actividad</p>
      <h2 className="mt-2 font-display text-2xl text-ink">Fotos recibidas</h2>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Archivos" value={String(status.stats.files)} />
        <Stat label="Subidas" value={String(status.stats.uploadSessions)} />
        <Stat label="Peso" value={`${mb} MB`} />
        <Stat label="Errores" value={String(status.stats.errors)} />
      </dl>
      <p className="mt-4 text-[0.72rem] text-ink-muted">
        Última subida:{" "}
        {status.stats.lastUploadAt
          ? new Date(status.stats.lastUploadAt).toLocaleString("es-CO")
          : "todavía ninguna"}
      </p>
      {status.stats.lastErrorMessage && (
        <p className="mt-1 break-words text-[0.72rem] text-rose-deep">
          Último error: {status.stats.lastErrorMessage}
        </p>
      )}
      {status.stats.recent.length > 0 && (
        <ul className="mt-4 space-y-1 text-[0.72rem] text-ink-soft">
          {status.stats.recent.slice(0, 6).map((event, index) => (
            <li key={`${event.at}-${index}`} className="flex justify-between gap-3">
              <span className="truncate">{event.name}</span>
              <span className="shrink-0 text-ink-muted">
                {new Date(event.at).toLocaleTimeString("es-CO")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stat({ label: title, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-ivory/70 px-4 py-3 text-center">
      <dt className="text-[0.58rem] uppercase tracking-[0.2em] text-ink-muted">{title}</dt>
      <dd className="mt-1 font-display text-2xl text-ink">{value}</dd>
    </div>
  );
}

function QrCard({ status }: { status: Status }) {
  const [monogram, setMonogram] = useState(false);
  const [copied, setCopied] = useState(false);

  return (
    <section className={card}>
      <p className={label}>Código QR de la boda</p>
      <h2 className="mt-2 font-display text-2xl text-ink">Escanea para subir tus fotos</h2>
      <p className="mt-2 break-all text-sm text-ink-soft">{status.siteUrl}</p>

      <div className="mt-5 flex flex-col items-center gap-4">
        <img
          src={`/api/admin/qr?format=svg&size=512${monogram ? "&monogram=1" : ""}`}
          alt={`Código QR que enlaza a ${status.siteUrl}`}
          className="h-56 w-56 rounded-2xl bg-white p-3 shadow-[0_18px_45px_-34px_rgba(59,48,42,0.6)]"
          width={512}
          height={512}
        />
        <label className="flex items-center gap-2 text-[0.72rem] text-ink-soft">
          <input
            type="checkbox"
            checked={monogram}
            onChange={(event) => setMonogram(event.target.checked)}
          />
          Añadir monograma “P&amp;A” al centro (versión SVG)
        </label>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <a className={primaryButton} href="/api/admin/qr?format=png&size=1024&download=1" download>
          PNG 1024
        </a>
        <a className={ghostButton} href="/api/admin/qr?format=png&size=3000&download=1" download>
          PNG alta resolución
        </a>
        <a
          className={ghostButton}
          href={`/api/admin/qr?format=svg&size=1024&download=1${monogram ? "&monogram=1" : ""}`}
          download
        >
          SVG para imprenta
        </a>
        <button
          type="button"
          className={ghostButton}
          onClick={async () => {
            await navigator.clipboard.writeText(status.siteUrl);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "¡Copiado!" : "Copiar enlace"}
        </button>
      </div>

      <p className="mt-4 text-[0.72rem] leading-relaxed text-ink-muted">
        El QR apunta siempre a la página pública de invitados (nunca al panel). Se genera a partir
        de <code>NEXT_PUBLIC_SITE_URL</code>: defínela con el dominio definitivo antes de imprimir.
      </p>
    </section>
  );
}

function TokenCard({ status }: { status: Status }) {
  const [token, setToken] = useState<string | null>(null);

  return (
    <section className={card}>
      <p className={label}>Despliegue sin disco (Vercel, Cloudflare)</p>
      <h2 className="mt-2 font-display text-2xl text-ink">Guardar la conexión en variables</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        En plataformas serverless el archivo de configuración se borra en cada despliegue. Copia
        estos valores a las variables de entorno para que la conexión sobreviva.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className={ghostButton}
          onClick={async () => {
            const res = await fetch("/api/admin/drive/token");
            const data = (await res.json()) as { refreshToken?: string | null };
            setToken(data.refreshToken ?? "—");
          }}
        >
          Mostrar refresh token
        </button>
      </div>
      {token && (
        <pre className="mt-4 overflow-x-auto rounded-2xl bg-ink/95 p-4 text-[0.68rem] leading-relaxed text-cream">
{`GOOGLE_REFRESH_TOKEN=${token}
GOOGLE_DRIVE_FOLDER_ID=${status.folder?.id ?? ""}
GOOGLE_DRIVE_FOLDER_NAME=${status.folder?.name ?? ""}`}
        </pre>
      )}
      <p className="mt-3 text-[0.72rem] text-ink-muted">
        Trátalo como una contraseña: da acceso de escritura a las carpetas creadas por esta web.
      </p>
    </section>
  );
}

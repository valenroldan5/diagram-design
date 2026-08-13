"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { uploadAll, type UploadItem } from "@/lib/uploader";

type Props = {
  maxFiles: number;
  maxFileMb: number;
};

const ACCEPT = "image/*,.heic,.heif,video/mp4,video/quicktime";
const PREVIEWABLE = /^image\/(jpeg|png|webp|gif)$/;

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function UploadFlow({ maxFiles, maxFileMb }: Props) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [phase, setPhase] = useState<"select" | "review" | "uploading" | "done">("select");
  const [notice, setNotice] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  const maxBytes = maxFileMb * 1024 * 1024;

  const update = useCallback((id: string, patch: Partial<UploadItem>) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }, []);

  const releasePreviews = useCallback((list: UploadItem[]) => {
    for (const item of list) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  }, []);

  const addFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const incoming = Array.from(fileList);
      const messages: string[] = [];

      setItems((current) => {
        const room = maxFiles - current.length;
        if (room <= 0) {
          messages.push(`Puedes subir hasta ${maxFiles} archivos a la vez.`);
          return current;
        }
        const accepted: UploadItem[] = [];
        for (const file of incoming) {
          if (accepted.length >= room) {
            messages.push(`Solo pudimos añadir ${room} archivo(s): el máximo es ${maxFiles}.`);
            break;
          }
          if (file.size > maxBytes) {
            messages.push(`“${file.name}” pesa más de ${maxFileMb} MB.`);
            continue;
          }
          if (file.size === 0) continue;
          accepted.push({
            id: newId(),
            file,
            previewUrl: PREVIEWABLE.test(file.type) ? URL.createObjectURL(file) : null,
            status: "pending",
            progress: 0,
          });
        }
        return [...current, ...accepted];
      });

      setNotice(messages[0] ?? null);
      setPhase("review");
    },
    [maxBytes, maxFileMb, maxFiles],
  );

  const remove = useCallback(
    (id: string) => {
      setItems((current) => {
        const target = current.find((item) => item.id === id);
        if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
        const next = current.filter((item) => item.id !== id);
        if (next.length === 0) setPhase("select");
        return next;
      });
    },
    [],
  );

  const start = useCallback(async () => {
    setNotice(null);
    setPhase("uploading");
    const snapshot = items;
    const result = await uploadAll(snapshot, update);
    setPhase("done");
    if (result.blocked) setNotice(result.blocked);
  }, [items, update]);

  const close = useCallback(() => {
    if (phase === "uploading") return;
    setOpen(false);
    openerRef.current?.focus();
  }, [phase]);

  const reset = useCallback(() => {
    setItems((current) => {
      releasePreviews(current);
      return [];
    });
    setPhase("select");
    setNotice(null);
  }, [releasePreviews]);

  // `document` solo existe tras el montaje en el cliente (el portal lo necesita).
  useEffect(() => setMounted(true), []);

  // Bloqueo de scroll de fondo + Escape + foco inicial mientras el panel está abierto.
  useEffect(() => {
    if (!open) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  // Solo al desmontar: liberar las miniaturas en cada cambio invalidaría las
  // que siguen en pantalla.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => () => releasePreviews(itemsRef.current), [releasePreviews]);

  const stats = useMemo(() => {
    const done = items.filter((item) => item.status === "done").length;
    const failed = items.filter((item) => item.status === "error").length;
    const overall = items.length
      ? Math.round(
          items.reduce(
            (total, item) => total + (item.status === "done" ? 100 : item.progress),
            0,
          ) / items.length,
        )
      : 0;
    return { done, failed, overall };
  }, [items]);

  const allDone = phase === "done" && stats.failed === 0 && stats.done > 0;

  return (
    <>
      <button
        ref={openerRef}
        type="button"
        onClick={() => {
          setOpen(true);
          setPhase(items.length ? "review" : "select");
        }}
        className="group relative inline-flex min-h-14 w-full max-w-xs items-center justify-center overflow-hidden rounded-full bg-ink px-10 text-[0.78rem] font-medium uppercase tracking-[0.28em] text-cream shadow-card transition duration-300 hover:bg-rose-deep active:scale-[0.98]"
      >
        <span className="relative">Subir fotos</span>
      </button>

      {/*
        El panel se monta en <body>: un ancestro animado con `transform` crea un
        bloque contenedor y dejaría el `fixed` recortado dentro del hero.
      */}
      {open &&
        mounted &&
        createPortal(
        <div
          className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-ink/35 backdrop-blur-[2px] sm:items-center"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="upload-title"
            className="animate-rise flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[2rem] bg-cream shadow-soft sm:max-w-lg sm:rounded-[1.75rem]"
          >
            <header className="relative shrink-0 border-b border-beige/60 px-14 pb-5 pt-6 text-center">
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                disabled={phase === "uploading"}
                aria-label="Cerrar"
                className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full text-ink-muted transition hover:bg-sand/60 hover:text-ink disabled:opacity-30"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
              <h2 id="upload-title" className="font-display text-[1.85rem] leading-tight text-ink">
                {allDone ? "¡Fotos subidas! ❤️" : "Comparte tus fotos 📸"}
              </h2>
              <p className="mx-auto mt-2 max-w-xs text-[0.82rem] leading-relaxed text-ink-soft">
                {allDone
                  ? "Gracias por compartir tus recuerdos con Paula y Alejandro."
                  : "Selecciona las fotos que quieras compartir de este día tan especial."}
              </p>
            </header>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPT}
                multiple
                className="sr-only"
                onChange={(event) => {
                  addFiles(event.target.files);
                  event.target.value = "";
                }}
              />

              {notice && (
                <p
                  role="status"
                  className="mb-4 rounded-2xl bg-blush/60 px-4 py-3 text-center text-[0.8rem] text-rose-deep"
                >
                  {notice}
                </p>
              )}

              {items.length === 0 ? (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="flex min-h-56 w-full flex-col items-center justify-center gap-4 rounded-[1.5rem] border border-dashed border-beige bg-ivory/70 px-6 py-10 text-center transition hover:border-rose hover:bg-ivory active:scale-[0.99]"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-blush/70 text-2xl">
                    🌿
                  </span>
                  <span className="text-[0.78rem] font-medium uppercase tracking-[0.24em] text-ink">
                    Seleccionar fotos
                  </span>
                  <span className="max-w-[16rem] text-[0.72rem] leading-relaxed text-ink-muted">
                    Puedes elegir varias a la vez. Hasta {maxFiles} archivos, {maxFileMb} MB cada
                    uno.
                  </span>
                </button>
              ) : (
                <>
                  {(phase === "uploading" || phase === "done") && (
                    <div className="mb-6" aria-live="polite">
                      <div className="mb-2 flex items-baseline justify-between text-[0.72rem] uppercase tracking-[0.2em] text-ink-soft">
                        <span>
                          {phase === "uploading"
                            ? "Subiendo tus fotos…"
                            : stats.failed
                              ? "Subida incompleta"
                              : "Listo"}
                        </span>
                        <span>
                          {stats.done} de {items.length}
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-sand"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={stats.overall}
                        aria-label="Progreso de la subida"
                      >
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${
                            phase === "uploading" ? "progress-shimmer" : "bg-rose"
                          }`}
                          style={{ width: `${Math.max(stats.overall, 3)}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                    {items.map((item) => (
                      <li key={item.id} className="animate-fade">
                        <div className="relative aspect-square overflow-hidden rounded-2xl bg-ivory ring-1 ring-beige/70">
                          {item.previewUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.previewUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-sand/50 text-xl">
                              {item.file.type.startsWith("video") ? "🎬" : "🖼️"}
                            </div>
                          )}

                          {item.status !== "pending" && (
                            <div className="absolute inset-0 flex items-center justify-center bg-ink/35 text-cream">
                              {item.status === "uploading" && (
                                <span className="text-[0.68rem] font-medium">{item.progress}%</span>
                              )}
                              {item.status === "done" && <span className="text-lg">✓</span>}
                              {item.status === "error" && <span className="text-lg">!</span>}
                            </div>
                          )}

                          {phase !== "uploading" && item.status !== "done" && (
                            <button
                              type="button"
                              onClick={() => remove(item.id)}
                              aria-label={`Quitar ${item.file.name}`}
                              className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-cream/90 text-ink shadow-sm transition hover:bg-cream"
                            >
                              <svg
                                viewBox="0 0 24 24"
                                className="h-3.5 w-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                aria-hidden="true"
                              >
                                <path d="m6 6 12 12M18 6 6 18" />
                              </svg>
                            </button>
                          )}
                        </div>
                        <p className="mt-1.5 truncate text-[0.62rem] text-ink-muted" title={item.file.name}>
                          {item.file.name}
                        </p>
                        <p
                          className={`text-[0.62rem] ${
                            item.status === "error" ? "text-rose-deep" : "text-ink-muted"
                          }`}
                        >
                          {item.status === "done" && "✓ Subida"}
                          {item.status === "uploading" && "Subiendo…"}
                          {item.status === "error" && (item.error ?? "Error")}
                          {item.status === "pending" && formatSize(item.file.size)}
                        </p>
                      </li>
                    ))}
                  </ul>

                  {phase !== "uploading" && phase !== "done" && items.length < maxFiles && (
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="mt-5 w-full rounded-full border border-beige py-3 text-[0.7rem] uppercase tracking-[0.22em] text-ink-soft transition hover:border-rose hover:text-rose-deep"
                    >
                      Añadir más fotos
                    </button>
                  )}
                </>
              )}
            </div>

            {items.length > 0 && (
              <footer className="shrink-0 border-t border-beige/60 bg-cream px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
                {phase === "done" ? (
                  <div className="space-y-3">
                    {stats.failed > 0 ? (
                      <>
                        <p className="text-center text-[0.82rem] text-ink-soft">
                          Algo salió mal 😢 No pudimos subir {stats.failed} archivo(s).
                        </p>
                        <button
                          type="button"
                          onClick={start}
                          className="min-h-13 w-full rounded-full bg-ink text-[0.75rem] uppercase tracking-[0.26em] text-cream transition hover:bg-rose-deep"
                        >
                          Intentar de nuevo
                        </button>
                      </>
                    ) : (
                      <p className="text-center font-display text-lg text-ink">
                        Tus recuerdos ya están guardados
                        <span className="animate-heartbeat ml-1 inline-block">❤️</span>
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={reset}
                      className="min-h-13 w-full rounded-full border border-beige text-[0.72rem] uppercase tracking-[0.24em] text-ink transition hover:border-rose hover:text-rose-deep"
                    >
                      Subir más fotos
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        reset();
                        close();
                      }}
                      className="w-full py-2 text-[0.7rem] uppercase tracking-[0.2em] text-ink-muted transition hover:text-ink"
                    >
                      Volver al inicio
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={start}
                    disabled={phase === "uploading"}
                    className="min-h-14 w-full rounded-full bg-ink text-[0.78rem] uppercase tracking-[0.28em] text-cream transition hover:bg-rose-deep disabled:opacity-60"
                  >
                    {phase === "uploading"
                      ? `Subiendo… ${stats.done} de ${items.length}`
                      : `Subir ${items.length} foto${items.length === 1 ? "" : "s"}`}
                  </button>
                )}
              </footer>
            )}
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

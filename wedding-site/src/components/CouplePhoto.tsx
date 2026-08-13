"use client";

import { useEffect, useRef, useState } from "react";

/**
 * La foto de los novios. Si todavía no se ha subido el archivo real, se muestra
 * un marcador elegante en lugar de una imagen rota: el administrador solo tiene
 * que dejar su foto en `public/images/paula-y-alejandro.jpg`.
 */
export function CouplePhoto({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  // La imagen se pinta en el HTML del servidor, así que su evento `error` puede
  // dispararse antes de la hidratación: al montar comprobamos también el estado.
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, []);

  return (
    <figure className="animate-reveal relative mx-auto w-full max-w-[19rem] sm:max-w-sm">
      <div className="photo-arch absolute -inset-2 border border-beige/70" aria-hidden="true" />
      <div className="photo-arch relative overflow-hidden bg-ivory shadow-soft ring-1 ring-beige/60">
        <div className="aspect-3/4 w-full">
          {failed ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-linear-to-b from-blush/60 via-ivory to-sand/70 px-6 text-center">
              <span className="font-display text-5xl text-rose-deep">P &amp; A</span>
              <span className="text-[0.62rem] uppercase tracking-[0.28em] text-ink-muted">
                Nuestra foto favorita
              </span>
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              ref={imgRef}
              src={src}
              alt="Paula y Alejandro el día de su boda"
              width={640}
              height={853}
              decoding="async"
              fetchPriority="high"
              className="h-full w-full object-cover"
              onError={() => setFailed(true)}
            />
          )}
        </div>
      </div>
    </figure>
  );
}

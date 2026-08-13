"use client";

import { useState } from "react";

/** Compartir el enlace con otros invitados. Discreto, nunca compite con el CTA. */
export function ShareButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  const share = async () => {
    const data = {
      title: "La Boda de Paula y Alejandro",
      text: "Comparte tus fotos de la boda de Paula y Alejandro 💌",
      url,
    };
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch {
        // El invitado canceló: no mostramos ningún error.
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={share}
      className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full px-5 py-2 text-[0.7rem] uppercase tracking-[0.22em] text-ink-soft transition hover:text-rose-deep active:scale-[0.98]"
    >
      <svg
        viewBox="0 0 24 24"
        className="h-3.5 w-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 16V4m0 0L8 8m4-4 4 4" />
        <path d="M20 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4" />
      </svg>
      {copied ? "¡Enlace copiado!" : "Compartir"}
    </button>
  );
}

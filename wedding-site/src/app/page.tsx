import { CouplePhoto } from "@/components/CouplePhoto";
import { Ornament } from "@/components/Ornament";
import { ShareButton } from "@/components/ShareButton";
import { UploadFlow } from "@/components/UploadFlow";
import { config, siteUrl } from "@/lib/config";

export const dynamic = "force-dynamic";

/**
 * Página pública. Sin cuentas, sin registro, sin Google: el invitado solo ve la
 * invitación y un botón.
 */
export default function WeddingPage() {
  const photo = process.env.NEXT_PUBLIC_COUPLE_PHOTO || "/images/paula-y-alejandro.jpg";
  const weddingDate = process.env.NEXT_PUBLIC_WEDDING_DATE;

  return (
    <div className="relative flex min-h-dvh flex-col">
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center px-6 pb-10 pt-12 text-center sm:pt-16">
        <p className="animate-rise text-[0.62rem] uppercase tracking-[0.42em] text-ink-muted">
          {weddingDate || "Nos casamos"}
        </p>

        <h1
          className="animate-rise mt-5 font-display text-ink"
          style={{ animationDelay: "80ms" }}
        >
          <span className="block text-[0.66rem] uppercase tracking-[0.4em] text-gold">
            La Boda de
          </span>
          <span className="mt-3 block text-[2.9rem] font-light leading-[1.05] tracking-tight sm:text-6xl">
            Paula
            <span className="mx-2 font-normal text-rose-deep sm:mx-3">&amp;</span>
            Alejandro
          </span>
        </h1>

        <Ornament className="animate-rise mt-7" />

        <div className="mt-9 w-full" style={{ animationDelay: "160ms" }}>
          <CouplePhoto src={photo} />
        </div>

        <p
          className="animate-rise mt-10 max-w-[19rem] font-display text-[1.45rem] leading-snug text-ink-soft sm:text-2xl"
          style={{ animationDelay: "240ms" }}
        >
          Comparte tus recuerdos con nosotros
        </p>

        <p
          className="animate-rise mt-3 max-w-[17rem] text-[0.8rem] leading-relaxed text-ink-muted"
          style={{ animationDelay: "300ms" }}
        >
          Las fotos que tomes hoy son parte de nuestra historia. Súbelas aquí y quedarán con
          nosotros para siempre.
        </p>

        <div
          className="animate-rise mt-9 flex w-full flex-col items-center"
          style={{ animationDelay: "360ms" }}
        >
          <UploadFlow
            maxFiles={config.limits.maxFilesPerUpload}
            maxFileMb={Math.round(config.limits.maxFileBytes / (1024 * 1024))}
          />
          <ShareButton url={siteUrl()} />
        </div>
      </main>

      <footer className="animate-fade px-6 pb-[max(2rem,env(safe-area-inset-bottom))] text-center">
        <Ornament className="mb-4" />
        <p className="font-display text-lg tracking-wide text-ink-soft">Paula &amp; Alejandro</p>
        <p className="mt-1 text-[0.6rem] uppercase tracking-[0.3em] text-ink-muted">
          Gracias por ser parte de nuestro día
        </p>
      </footer>
    </div>
  );
}

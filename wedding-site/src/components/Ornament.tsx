/** Línea fina con un pequeño rombo al centro, como en una invitación impresa. */
export function Ornament({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-3 ${className}`} aria-hidden="true">
      <span className="h-px w-16 bg-linear-to-r from-transparent to-beige sm:w-24" />
      <span className="text-[0.6rem] text-gold">◆</span>
      <span className="h-px w-16 bg-linear-to-l from-transparent to-beige sm:w-24" />
    </div>
  );
}

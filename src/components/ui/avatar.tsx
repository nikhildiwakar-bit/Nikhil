import { cn } from "@/lib/utils";

/** Player/coach picture, or their jersey number / initial when there's no photo. */
export function Avatar({
  name,
  photoUrl,
  fallback,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  fallback?: string | number | null;
  className?: string;
}) {
  const base = cn(
    "flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 font-display font-bold text-primary",
    className,
  );
  if (photoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- uploaded/remote images; sizes are tiny
      <img
        src={photoUrl}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={cn(base, "object-cover")}
      />
    );
  }
  return (
    <span className={base} aria-hidden>
      {fallback ?? name.charAt(0)}
    </span>
  );
}

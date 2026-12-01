import Link from "next/link";
import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

/** Renders the official logo when configured, otherwise a text wordmark placeholder. */
export function Logo({ className, logoUrl }: { className?: string; logoUrl?: string | null }) {
  const src = logoUrl ?? brand.logoSrc;
  return (
    <Link
      href="/dashboard"
      className={cn("inline-flex items-center rounded-md", className)}
      aria-label={`${brand.name} home`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin-configured URL on any host
        <img src={src} alt={brand.name} className="h-9 w-auto" />
      ) : (
        <span className="font-display text-2xl font-extrabold uppercase italic tracking-tight text-primary">
          {brand.name}
        </span>
      )}
    </Link>
  );
}

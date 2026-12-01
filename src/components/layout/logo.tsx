import Link from "next/link";
import { DiscMark } from "@/components/brand/disc-mark";
import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

/**
 * The official logo when configured in Settings; otherwise the disc icon with
 * the JUMBISH wordmark. `onDark` is for the always-dark sidebar.
 */
export function Logo({
  className,
  logoUrl,
  onDark = false,
}: {
  className?: string;
  logoUrl?: string | null;
  onDark?: boolean;
}) {
  const src = logoUrl ?? brand.logoSrc;
  return (
    <Link
      href="/dashboard"
      className={cn("inline-flex items-center gap-2 rounded-md", className)}
      aria-label={`${brand.name} home`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin-configured URL on any host
        <img src={src} alt={brand.name} width={215} height={51} className="h-8 w-auto" />
      ) : (
        <>
          <DiscMark />
          <span
            className={cn(
              "font-display text-2xl font-extrabold uppercase italic leading-none tracking-tight",
              onDark ? "text-white" : "text-foreground",
            )}
          >
            {brand.name}
          </span>
        </>
      )}
    </Link>
  );
}

import { useId } from "react";
import { cn } from "@/lib/utils";

/** A flying disc seen at an angle: the app's icon (not an official team logo). */
export function DiscMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 40 28" className={cn("h-7 w-10", className)} aria-hidden>
      <defs>
        <linearGradient id={`top-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="hsl(24 100% 62%)" />
          <stop offset="1" stopColor="hsl(var(--primary))" />
        </linearGradient>
      </defs>
      {/* rim (underside) */}
      <ellipse cx="20" cy="16.5" rx="18" ry="8.5" fill="hsl(10 85% 38%)" />
      {/* top face */}
      <ellipse cx="20" cy="13" rx="18" ry="8.5" fill={`url(#top-${id})`} />
      {/* flight rings */}
      <ellipse
        cx="20"
        cy="13"
        rx="12"
        ry="5.4"
        fill="none"
        stroke="white"
        strokeOpacity=".45"
        strokeWidth="1.2"
      />
      <ellipse
        cx="20"
        cy="13"
        rx="6.5"
        ry="2.8"
        fill="none"
        stroke="white"
        strokeOpacity=".3"
        strokeWidth="1"
      />
      {/* highlight */}
      <path
        d="M7 10.5c3.5-3.2 9-4.6 14.5-4.4"
        stroke="white"
        strokeOpacity=".55"
        strokeWidth="1.4"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

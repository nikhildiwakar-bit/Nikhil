import { cn } from "@/lib/utils";

/**
 * An ultimate field from above: end zones (striped), goal lines, brick marks
 * and a disc's flight path curving downfield. Decorative only.
 */
export function FieldGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1000 400"
      preserveAspectRatio="xMidYMid slice"
      className={cn("h-full w-full", className)}
      aria-hidden
    >
      <defs>
        <pattern
          id="ez"
          width="18"
          height="18"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="8" height="18" fill="white" fillOpacity=".05" />
        </pattern>
        <linearGradient id="flight" x1="0" x2="1">
          <stop offset="0" stopColor="hsl(var(--primary))" stopOpacity="0" />
          <stop offset="1" stopColor="hsl(var(--primary))" stopOpacity=".9" />
        </linearGradient>
      </defs>
      {/* mowing stripes */}
      {Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={i * 100} y="0" width="50" height="400" fill="white" fillOpacity=".018" />
      ))}
      <g fill="none" stroke="white" strokeOpacity=".22" strokeWidth="2">
        <rect x="40" y="40" width="920" height="320" rx="2" />
        <line x1="210" y1="40" x2="210" y2="360" />
        <line x1="790" y1="40" x2="790" y2="360" />
      </g>
      <rect x="41" y="41" width="168" height="318" fill="url(#ez)" />
      <rect x="791" y="41" width="168" height="318" fill="url(#ez)" />
      {/* brick marks */}
      {[330, 670].map((x) => (
        <g key={x} stroke="white" strokeOpacity=".35" strokeWidth="2.5" strokeLinecap="round">
          <line x1={x - 8} y1="192" x2={x + 8} y2="208" />
          <line x1={x + 8} y1="192" x2={x - 8} y2="208" />
        </g>
      ))}
      {/* the throw */}
      <path
        d="M120 320 C 300 150, 470 95, 640 120"
        fill="none"
        stroke="url(#flight)"
        strokeWidth="3"
        strokeDasharray="2 10"
        strokeLinecap="round"
      />
      <g transform="translate(640 120) rotate(8)">
        <ellipse rx="22" ry="9" cy="3" fill="hsl(10 85% 38%)" />
        <ellipse rx="22" ry="9" fill="hsl(var(--primary))" />
        <ellipse rx="13" ry="5" fill="none" stroke="white" strokeOpacity=".5" strokeWidth="1.5" />
      </g>
    </svg>
  );
}

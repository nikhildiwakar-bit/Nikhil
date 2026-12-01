import { cn } from "@/lib/utils";

/**
 * An ultimate field from above with a name painted in each end zone, as on a
 * real pitch: our team on the left, the opponent on the right.
 */
export function FieldGraphic({
  home,
  away,
  className,
}: {
  home: string;
  away: string;
  className?: string;
}) {
  const fit = (s: string) => (s.length > 14 ? 34 : s.length > 9 ? 44 : 56);
  return (
    <svg
      viewBox="0 0 1000 400"
      preserveAspectRatio="xMidYMid slice"
      className={cn("h-full w-full", className)}
      role="img"
      aria-label={`${home} versus ${away}`}
    >
      <defs>
        <pattern
          id="ez"
          width="18"
          height="18"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="8" height="18" fill="white" fillOpacity=".06" />
        </pattern>
      </defs>
      {Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={i * 100} y="0" width="50" height="400" fill="white" fillOpacity=".018" />
      ))}
      <g fill="none" stroke="white" strokeOpacity=".28" strokeWidth="2">
        <rect x="30" y="30" width="940" height="340" rx="2" />
        <line x1="260" y1="30" x2="260" y2="370" />
        <line x1="740" y1="30" x2="740" y2="370" />
      </g>
      <rect x="31" y="31" width="228" height="338" fill="url(#ez)" />
      <rect x="741" y="31" width="228" height="338" fill="url(#ez)" />
      {/* team names, reading along each end zone */}
      <g
        fontFamily="var(--font-display), Impact, sans-serif"
        fontStyle="italic"
        fontWeight="800"
        textAnchor="middle"
      >
        <text
          transform="translate(145 200) rotate(-90)"
          fontSize={fit(home)}
          fill="hsl(var(--primary))"
          letterSpacing="2"
          dominantBaseline="middle"
        >
          {home.toUpperCase()}
        </text>
        <text
          transform="translate(855 200) rotate(90)"
          fontSize={fit(away)}
          fill="white"
          fillOpacity=".92"
          letterSpacing="2"
          dominantBaseline="middle"
        >
          {away.toUpperCase()}
        </text>
      </g>
    </svg>
  );
}

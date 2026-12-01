/**
 * Brand configuration.
 *
 * Logo: the JUMBISH wordmark supplied by the team (public/brand/jumbish-logo.png,
 * black background removed so it sits on any surface). The orange theme colour
 * follows it. A logo URL set in Settings overrides this file.
 */
export const brand = {
  name: "JUMBISH",
  tagline: "Ultimate Frisbee Team Platform",
  /** Path to the official logo in /public/brand. null = render the text wordmark. */
  logoSrc: "/brand/jumbish-logo.png" as string | null,
} as const;

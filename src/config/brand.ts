/**
 * Brand configuration.
 *
 * PLACEHOLDER VALUES: The official JUMBISH logo and colours have not been
 * confirmed. The wordmark style below (orange-red on dark) mirrors the image
 * shared during planning and must be replaced once the team supplies assets.
 * Colours live as CSS variables in src/styles/globals.css; in Phase 2 they
 * will also be overridable from the BrandSettings table.
 */
export const brand = {
  name: "JUMBISH",
  tagline: "Ultimate Frisbee Team Platform",
  /** Path to an official logo in /public/brand. null = render text wordmark. */
  logoSrc: null as string | null,
} as const;

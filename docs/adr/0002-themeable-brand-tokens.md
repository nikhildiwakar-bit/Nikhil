# ADR 0002: Brand as CSS variables

**Status:** Accepted (Phase 1)

**Decision:** All colours are HSL CSS variables in `src/styles/globals.css`. Tailwind maps them to semantic names (`primary`, `surface`, `muted`, …), and components use only the semantic names.

**Why:** The official JUMBISH logo and colours are not yet confirmed. The current orange-red palette and text wordmark are **placeholders** based on the image shared during planning. Rebranding means editing one file now, or a `BrandSettings` row from Phase 2 onward.

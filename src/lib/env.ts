import { z } from "zod";

/**
 * Validated environment. Import `env` instead of reading process.env directly
 * so a misconfigured deployment fails fast with a clear message.
 * Server-only secrets are added here in later phases.
 */
const schema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
});

const parsed = schema.safeParse({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
});

if (!parsed.success) {
  throw new Error(`Invalid environment variables: ${parsed.error.message}`);
}

export const env = parsed.data;

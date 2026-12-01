import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** 256-bit random token, base64url. */
export function generateToken() {
  return randomBytes(32).toString("base64url");
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

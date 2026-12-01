import "server-only";
import { serverEnv } from "@/server/env";
import { AppError } from "@/server/errors";

type Mail = { to: string; subject: string; text: string };

export const isMailConfigured = () => Boolean(serverEnv.RESEND_API_KEY && serverEnv.MAIL_FROM);

/** Call before creating records that depend on an e-mail being sent. */
export function assertMailConfigured() {
  if (!isMailConfigured() && process.env.NODE_ENV === "production") {
    throw new AppError(
      "CONFIG_ERROR",
      "E-mail is not configured (RESEND_API_KEY / MAIL_FROM), so invitations can't be sent.",
    );
  }
}

/**
 * Sends e-mail through Resend's HTTP API when RESEND_API_KEY is configured.
 * Without a key, development prints the message to the server console
 * (clearly labelled); production refuses, so links are never silently lost.
 */
export async function sendMail(mail: Mail) {
  if (isMailConfigured()) {
    const res = await fetch(serverEnv.RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serverEnv.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: serverEnv.MAIL_FROM,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
      }),
    });
    if (!res.ok) {
      console.error("[mail] Resend error", res.status, await res.text().catch(() => ""));
      throw new AppError("INTERNAL_ERROR", "Could not send e-mail. Please try again later.");
    }
    return { delivered: true as const };
  }
  assertMailConfigured();
  console.info(
    `\n[mail:dev-console] E-mail not configured, printing instead.\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`,
  );
  return { delivered: false as const };
}

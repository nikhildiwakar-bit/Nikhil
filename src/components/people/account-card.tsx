import { KeyRound } from "lucide-react";
import { ActionButton } from "@/components/forms/action-button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

export type AccountState = "NONE" | "INVITED" | "ACTIVE" | "DEACTIVATED";

const LABEL: Record<
  AccountState,
  { text: string; tone: "neutral" | "warning" | "success" | "danger"; help: string }
> = {
  NONE: {
    text: "No login",
    tone: "neutral",
    help: "Profile only. Create a login to let them sign in.",
  },
  INVITED: {
    text: "Invite pending",
    tone: "warning",
    help: "They've been invited but haven't set a password yet. Resend from Users.",
  },
  ACTIVE: {
    text: "Can sign in",
    tone: "success",
    help: "Manage role or deactivate from the Users page.",
  },
  DEACTIVATED: { text: "Deactivated", tone: "danger", help: "Reactivate from the Users page." },
};

/** Login status for a player/coach profile, with a "create login" action for admins. */
export function AccountCard({
  state,
  email,
  url,
  canManage,
}: {
  state: AccountState;
  email: string | null;
  url: string;
  canManage: boolean;
}) {
  const l = LABEL[state];
  return (
    <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 text-primary" aria-hidden />
        <div>
          <p className="font-medium">
            App login{" "}
            <Badge tone={l.tone} className="ml-1 align-middle">
              {l.text}
            </Badge>
          </p>
          <p className="text-sm text-muted-foreground">{l.help}</p>
        </div>
      </div>
      {canManage &&
        state === "NONE" &&
        (email ? (
          <ActionButton
            method="POST"
            url={url}
            successMessage={`Login created. Invite sent to ${email}.`}
            confirm={`Create a login for ${email} and e-mail an invitation?`}
          >
            Create login & invite
          </ActionButton>
        ) : (
          <p className="text-sm text-muted-foreground">Add an e-mail below to create a login.</p>
        ))}
    </Card>
  );
}

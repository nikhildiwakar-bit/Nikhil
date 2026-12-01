import type { ReactNode } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { BottomNav } from "@/components/layout/mobile-nav";
import { requirePageActor } from "@/server/auth/current-user";
import { ROLE_LABELS } from "@/server/auth/permissions";
import { unreadCount } from "@/server/services/notifications";
import { getSettings } from "@/server/services/settings";
import { hexToHslTriplet } from "@/lib/color";
import { isOpenAccess } from "@/server/auth/mode";

// Every page here depends on the signed-in user.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await requirePageActor();
  const open = isOpenAccess();
  // Account management doesn't exist without sign-in.
  const hide = open ? ["/users"] : [];
  const [unread, settings] = await Promise.all([unreadCount(actor), getSettings(actor)]);
  // Team brand colours from Settings override the placeholder tokens (values are regex-validated hex).
  const primary = hexToHslTriplet(settings.primaryColor);
  const accent = hexToHslTriplet(settings.accentColor);
  const brandCss =
    primary || accent
      ? `:root,.dark{${primary ? `--primary:${primary};--ring:${primary};` : ""}${accent ? `--accent:${accent};` : ""}}`
      : null;
  return (
    <div className="flex min-h-dvh">
      {brandCss && <style>{brandCss}</style>}
      <Sidebar role={actor.role} logoUrl={settings.logoUrl} hide={hide} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          role={actor.role}
          roleLabel={ROLE_LABELS[actor.role]}
          name={actor.name}
          email={actor.email}
          unread={unread}
          openAccess={open}
          hide={hide}
          logoUrl={settings.logoUrl}
        />
        <main id="main" className="flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-10">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
      <BottomNav role={actor.role} hide={hide} />
    </div>
  );
}

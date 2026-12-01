"use client";
import type { Role } from "@prisma/client";
import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { findNavItem } from "@/config/nav";
import { MobileDrawer } from "./mobile-nav";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";
import { Logo } from "./logo";

type Props = {
  role: Role;
  roleLabel: string;
  name: string;
  email: string;
  unread: number;
  logoUrl?: string | null;
  openAccess?: boolean;
  hide?: string[];
};

export function Topbar({
  role,
  roleLabel,
  name,
  email,
  unread,
  logoUrl,
  openAccess = false,
  hide = [],
}: Props) {
  const pathname = usePathname();
  const current = pathname.startsWith("/notifications")
    ? { title: "Notifications" }
    : pathname.startsWith("/account")
      ? { title: "Account" }
      : findNavItem(pathname);
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur sm:px-6">
      <MobileDrawer role={role} logoUrl={logoUrl} hide={hide} />
      <div className="lg:hidden">
        <Logo className="text-xl" logoUrl={logoUrl} />
      </div>
      <p className="hidden text-sm font-medium text-muted-foreground lg:block">{current?.title}</p>
      <div className="ml-auto flex items-center gap-1">
        <Link
          href="/notifications"
          aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
          className="relative inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-muted"
        >
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>
        <ThemeToggle />
        {!openAccess && <UserMenu name={name} email={email} roleLabel={roleLabel} />}
      </div>
    </header>
  );
}

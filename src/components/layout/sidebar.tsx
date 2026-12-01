"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import type { Role } from "@prisma/client";
import { navForRole } from "@/config/nav";
import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

export function NavLinks({
  role,
  hide = [],
  onNavigate,
}: {
  role: Role;
  hide?: string[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {navForRole(role, hide).map(({ href, title, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {active && (
              <motion.span
                layoutId="nav-active"
                className="absolute inset-0 rounded-md bg-primary/10"
                transition={{ type: "spring", stiffness: 400, damping: 35 }}
              />
            )}
            <Icon className="relative h-5 w-5" aria-hidden />
            <span className="relative">{title}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function Sidebar({
  role,
  logoUrl,
  hide = [],
}: {
  role: Role;
  logoUrl?: string | null;
  hide?: string[];
}) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r bg-surface px-4 py-6 lg:flex">
      <div className="mb-8 px-3">
        <Logo logoUrl={logoUrl} />
      </div>
      <div className="flex-1 overflow-y-auto">
        <NavLinks role={role} hide={hide} />
      </div>
      <p className="px-3 text-xs text-muted-foreground">{brand.tagline}</p>
    </aside>
  );
}

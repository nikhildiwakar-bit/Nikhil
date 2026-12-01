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
              "relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              active ? "text-white" : "text-side-muted hover:bg-white/5 hover:text-side-foreground",
            )}
          >
            {active && (
              <motion.span
                layoutId="nav-active"
                className="absolute inset-0 rounded-lg bg-white/[0.07] shadow-[inset_3px_0_0_hsl(var(--primary))]"
                transition={{ type: "spring", stiffness: 400, damping: 35 }}
              />
            )}
            <Icon className={cn("relative h-5 w-5", active && "text-primary")} aria-hidden />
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
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-side px-4 py-6 text-side-foreground lg:flex">
      <div className="mb-8 px-3">
        <Logo logoUrl={logoUrl} onDark />
      </div>
      <div className="flex-1 overflow-y-auto">
        <NavLinks role={role} hide={hide} />
      </div>
      {/* End zone */}
      <div className="relative mt-6 overflow-hidden rounded-xl border border-white/10 p-4">
        <div className="endzone-stripes absolute inset-0 opacity-[0.12]" aria-hidden />
        <p className="relative font-display text-sm font-bold uppercase italic tracking-wide text-white">
          Spirit of the Game
        </p>
        <p className="relative text-xs text-side-muted">{brand.tagline}</p>
      </div>
    </aside>
  );
}

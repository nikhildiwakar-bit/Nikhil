import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { brand } from "@/config/brand";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="mb-8 text-center">
        <p className="font-display text-5xl font-extrabold uppercase italic tracking-tight text-primary">
          {brand.name}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">{brand.tagline}</p>
      </div>
      <main id="main" className="w-full max-w-sm rounded-lg border bg-surface p-6 shadow-sm sm:p-8">
        {children}
      </main>
    </div>
  );
}

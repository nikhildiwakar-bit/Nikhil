"use client";
import { LogOut, UserCog } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api-client";

export function UserMenu({
  name,
  email,
  roleLabel,
}: {
  name: string;
  email: string;
  roleLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function logout() {
    setPending(true);
    try {
      await api("POST", "/api/auth/logout");
      router.replace("/login");
      router.refresh();
    } catch {
      toast.error("Couldn't sign out. Please try again.");
      setPending(false);
    }
  }

  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary"
      >
        {initials}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-40 w-64 rounded-lg border bg-surface p-2 shadow-lg"
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{email}</p>
            <p className="mt-1 text-xs font-medium text-primary">{roleLabel}</p>
          </div>
          <div className="my-1 border-t" />
          <Link
            role="menuitem"
            href="/account"
            onClick={() => setOpen(false)}
            className="flex h-10 items-center gap-2 rounded-md px-4 text-sm font-medium hover:bg-muted"
          >
            <UserCog className="h-4 w-4" /> Account settings
          </Link>
          <Button
            role="menuitem"
            variant="ghost"
            className="w-full justify-start"
            onClick={logout}
            loading={pending}
          >
            {!pending && <LogOut className="h-4 w-4" />} Sign out
          </Button>
        </div>
      )}
    </div>
  );
}

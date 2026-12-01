"use client";
import { Copy, Download, Sheet } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/**
 * Export a stats table: download a CSV (opens in Google Sheets/Excel), or copy
 * an =IMPORTDATA formula that keeps a Google Sheet in sync (needs the app to be
 * reachable on the internet without sign-in, i.e. live in open-access mode).
 */
export function SheetsExport({ query, openAccess }: { query: string; openAccess: boolean }) {
  const toast = useToast();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const path = `/api/v1/performance/export${query ? `?${query}` : ""}`;
  const formula = `=IMPORTDATA("${origin}${path}")`;
  const isLocal = /localhost|127\.0\.0\.1/.test(origin);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={path}
        className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
      >
        <Download className="h-4 w-4" /> Export CSV
      </a>
      <a
        href="https://sheets.new"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted"
      >
        <Sheet className="h-4 w-4" /> New Google Sheet
      </a>
      {openAccess && (
        <Button
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(formula);
              toast.success(
                isLocal
                  ? "Formula copied. It works once the app is live (not on localhost)."
                  : "Formula copied: paste it into cell A1 of a Google Sheet",
              );
            } catch {
              toast.error(`Copy this into cell A1: ${formula}`);
            }
          }}
        >
          <Copy className="h-4 w-4" /> Copy live Sheets formula
        </Button>
      )}
    </div>
  );
}

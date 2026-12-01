import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Titled card with an optional "view all" link and a built-in empty message. */
export function Section({
  title,
  href,
  empty,
  children,
  isEmpty,
}: {
  title: string;
  href?: string;
  empty: string;
  children: ReactNode;
  isEmpty: boolean;
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{title}</CardTitle>
        {href && (
          <Link href={href} className="text-sm font-medium text-primary hover:underline">
            View all
          </Link>
        )}
      </CardHeader>
      <CardContent>
        {isEmpty ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}

export function ListRow({
  href,
  title,
  meta,
  right,
}: {
  href?: string;
  title: ReactNode;
  meta?: ReactNode;
  right?: ReactNode;
}) {
  const inner = (
    <>
      <div className="min-w-0">
        <p className="truncate font-medium">{title}</p>
        {meta && <p className="truncate text-xs text-muted-foreground">{meta}</p>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </>
  );
  const cls = "flex items-center justify-between gap-3 rounded-md px-2 py-2.5";
  return href ? (
    <Link href={href} className={`${cls} hover:bg-muted`}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

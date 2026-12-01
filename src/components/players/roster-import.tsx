"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Td, Th, THead, Table, Tr } from "@/components/data/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { titleCase } from "@/lib/format";
import { parseRoster } from "@/lib/roster-import";

export function RosterImport({ existingJerseys }: { existingJerseys: number[] }) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string[] | undefined>>({});
  const router = useRouter();
  const toast = useToast();
  const parsed = useMemo(() => parseRoster(text), [text]);
  const valid = parsed.filter((p) => p.row);
  const invalid = parsed.length - valid.length;
  const taken = new Set(existingJerseys);

  async function submit() {
    setPending(true);
    setServerErrors({});
    try {
      const res = await api<{ imported: number }>("POST", "/api/v1/players/import", {
        rows: valid.map((p) => p.row),
      });
      toast.success(`Imported ${res.imported} players`);
      router.push("/players");
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        setServerErrors(e.fieldErrors ?? {});
        toast.error(e.message);
      } else toast.error("Import failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="roster">Paste your roster</Label>
        <Textarea
          id="roster"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-h-48 font-mono"
          placeholder={
            "One player per line, e.g.\nFirstname Lastname (M) #7\n\nor CSV: name, jersey, position, gender, email, phone"
          }
        />
        <p className="text-xs text-muted-foreground">
          Gender: M / F / O. Position: Handler / Cutter / Hybrid. Jersey numbers may repeat.
        </p>
      </div>
      {parsed.length > 0 && (
        <>
          <p className="text-sm">
            <span className="font-semibold">{valid.length}</span> ready to import
            {invalid > 0 && (
              <span className="text-danger"> · {invalid} with errors (fix or remove them)</span>
            )}
          </p>
          <Table>
            <THead>
              <tr>
                <Th>Line</Th>
                <Th>#</Th>
                <Th>Name</Th>
                <Th>Gender</Th>
                <Th>Position</Th>
                <Th>Check</Th>
              </tr>
            </THead>
            <tbody>
              {parsed.map((p, i) => {
                const idx = valid.indexOf(p);
                const srvErr =
                  idx >= 0
                    ? Object.entries(serverErrors).find(([k]) =>
                        k.startsWith(`rows.${idx}.`),
                      )?.[1]?.[0]
                    : undefined;
                return (
                  <Tr key={i}>
                    <Td className="text-muted-foreground">{p.line}</Td>
                    {p.row ? (
                      <>
                        <Td className="font-display font-bold">{p.row.jerseyNumber ?? "–"}</Td>
                        <Td className="font-medium">{p.row.fullName}</Td>
                        <Td>{p.row.gender ? titleCase(p.row.gender) : "—"}</Td>
                        <Td>{p.row.position ? titleCase(p.row.position) : "—"}</Td>
                        <Td>
                          {srvErr ? (
                            <Badge tone="danger">{srvErr}</Badge>
                          ) : p.row.jerseyNumber != null && taken.has(p.row.jerseyNumber) ? (
                            <Badge tone="warning">Jersey already on roster</Badge>
                          ) : (
                            <Badge tone="success">OK</Badge>
                          )}
                        </Td>
                      </>
                    ) : (
                      <Td colSpan={5}>
                        <span className="mr-2 font-mono text-xs">{p.raw}</span>
                        <Badge tone="danger">{p.error}</Badge>
                      </Td>
                    )}
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </>
      )}
      <div>
        <Button onClick={submit} loading={pending} disabled={!valid.length || invalid > 0}>
          Import {valid.length || ""} player{valid.length === 1 ? "" : "s"}
        </Button>
      </div>
    </div>
  );
}

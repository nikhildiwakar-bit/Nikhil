/**
 * Parses pasted roster text into player rows. Accepts either
 *   - one player per line, e.g. "Akshit Nigania (M) #7"  (gender and jersey optional), or
 *   - CSV with columns: name, jersey, position, gender, email, phone  (header row optional).
 * Pure function: shared by the import page and unit tests. The server re-validates every row.
 */
export type ImportRow = {
  fullName: string;
  jerseyNumber: number | null;
  position: "HANDLER" | "CUTTER" | "HYBRID" | null;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  email: string | null;
  phone: string | null;
};
export type ParsedLine = { line: number; raw: string; row?: ImportRow; error?: string };

const GENDER: Record<string, ImportRow["gender"]> = {
  m: "MALE",
  male: "MALE",
  f: "FEMALE",
  female: "FEMALE",
  w: "FEMALE",
  o: "OTHER",
  other: "OTHER",
};
const POSITION: Record<string, ImportRow["position"]> = {
  handler: "HANDLER",
  h: "HANDLER",
  cutter: "CUTTER",
  c: "CUTTER",
  hybrid: "HYBRID",
};

function jersey(v: string | undefined): number | null | "invalid" {
  const t = (v ?? "").replace("#", "").trim();
  if (!t) return null;
  if (!/^\d{1,2}$/.test(t)) return "invalid";
  return Number(t);
}

function splitCsv(line: string) {
  const out: string[] = [];
  let cur = "",
    quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) {
      out.push(cur);
      cur = "";
    }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function parseRoster(text: string): ParsedLine[] {
  const lines = text
    .split(/\r?\n/)
    .map((raw, i) => ({ raw: raw.trim(), line: i + 1 }))
    .filter((l) => l.raw);
  return lines
    .filter((l, i) => !(i === 0 && /^name\s*,/i.test(l.raw))) // optional CSV header
    .map(({ raw, line }) => {
      let name: string,
        j: string | undefined,
        pos: string | undefined,
        gen: string | undefined,
        email: string | undefined,
        phone: string | undefined;
      if (raw.includes(",")) {
        [name = "", j, pos, gen, email, phone] = splitCsv(raw);
      } else {
        const m = /^(.*?)\s*(?:\(([A-Za-z]+)\))?\s*(?:#\s*(\S+))?\s*$/.exec(raw)!;
        name = m[1] ?? "";
        gen = m[2];
        j = m[3];
      }
      name = name.replace(/\s+/g, " ").trim();
      if (!name) return { line, raw, error: "Missing name" };
      if (name.length > 120) return { line, raw, error: "Name is too long" };
      const num = jersey(j);
      if (num === "invalid" || (typeof num === "number" && num > 99))
        return { line, raw, error: "Jersey must be 0–99" };
      const g = gen ? GENDER[gen.toLowerCase()] : null;
      if (gen && g === undefined)
        return { line, raw, error: `Unknown gender "${gen}" (use M/F/O)` };
      const p = pos ? POSITION[pos.toLowerCase()] : null;
      if (pos && p === undefined) return { line, raw, error: `Unknown position "${pos}"` };
      return {
        line,
        raw,
        row: {
          fullName: name,
          jerseyNumber: num,
          position: p ?? null,
          gender: g ?? null,
          email: email || null,
          phone: phone || null,
        },
      };
    });
}

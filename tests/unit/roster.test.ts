import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { playerImportSchema } from "@/lib/validation/resources";

const roster = JSON.parse(readFileSync(path.join(__dirname, "../../prisma/roster.json"), "utf8"));

describe("team roster file", () => {
  it("has the 16 players provided by the team, all valid", () => {
    expect(roster.players).toHaveLength(16);
    expect(() => playerImportSchema.parse({ rows: roster.players })).not.toThrow();
    const names = roster.players.map((p: { fullName: string }) => p.fullName.toLowerCase());
    expect(new Set(names).size).toBe(16);
  });
  it("has the coach and no contact details", () => {
    expect(roster.coaches.map((c: { fullName: string }) => c.fullName)).toEqual(["Rutvik Nayka"]);
    expect(JSON.stringify(roster)).not.toMatch(/@|phone|\+91/i);
  });
});

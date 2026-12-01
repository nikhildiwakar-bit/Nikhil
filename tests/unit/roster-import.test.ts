import { describe, expect, it } from "vitest";
import { parseRoster } from "@/lib/roster-import";

describe("roster import parser", () => {
  it("understands 'Name (M) #7' lines, including missing spaces and #0", () => {
    const r = parseRoster("Akshit Nigania (M) #7\nKaran Sharma (M)#26\nHardik Jikkar (M) #0\n\n  ");
    expect(r.map((x) => x.row)).toEqual([
      {
        fullName: "Akshit Nigania",
        jerseyNumber: 7,
        gender: "MALE",
        position: null,
        email: null,
        phone: null,
      },
      {
        fullName: "Karan Sharma",
        jerseyNumber: 26,
        gender: "MALE",
        position: null,
        email: null,
        phone: null,
      },
      {
        fullName: "Hardik Jikkar",
        jerseyNumber: 0,
        gender: "MALE",
        position: null,
        email: null,
        phone: null,
      },
    ]);
  });
  it("allows lines without gender or jersey", () => {
    expect(parseRoster("Plain Name")[0]!.row).toMatchObject({
      fullName: "Plain Name",
      jerseyNumber: null,
      gender: null,
    });
    expect(parseRoster("Someone #12")[0]!.row).toMatchObject({
      fullName: "Someone",
      jerseyNumber: 12,
    });
  });
  it("parses CSV with an optional header and quoted fields", () => {
    const r = parseRoster(
      'name, jersey, position, gender, email, phone\n"Doe, Jane", 21, cutter, F, jane@x.com, 999',
    );
    expect(r).toHaveLength(1);
    expect(r[0]!.row).toEqual({
      fullName: "Doe, Jane",
      jerseyNumber: 21,
      position: "CUTTER",
      gender: "FEMALE",
      email: "jane@x.com",
      phone: "999",
    });
  });
  it("reports bad lines with their line numbers", () => {
    const r = parseRoster("Good (M) #1\nBad Jersey #123\nWeird (X) #2\n, 5");
    expect(r.map((x) => [x.line, x.error ?? "ok"])).toEqual([
      [1, "ok"],
      [2, "Jersey must be 0–99"],
      [3, 'Unknown gender "X" (use M/F/O)'],
      [4, "Missing name"],
    ]);
  });
});

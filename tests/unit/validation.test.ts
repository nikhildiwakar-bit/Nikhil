import { describe, expect, it } from "vitest";
import { resetPasswordSchema, loginSchema } from "@/lib/validation/auth";
import {
  matchCreateSchema,
  mediaCreateSchema,
  playerCreateSchema,
  settingsUpdateSchema,
  trainingCreateSchema,
} from "@/lib/validation/resources";
import { homePathForRole, safeNextPath } from "@/lib/routes";
import { hexToHslTriplet } from "@/lib/color";

describe("auth validation", () => {
  it("normalises e-mail", () => {
    expect(loginSchema.parse({ email: "  Admin@Example.COM ", password: "x" }).email).toBe(
      "admin@example.com",
    );
  });
  it("enforces password policy and confirmation", () => {
    const base = { token: "t".repeat(40) };
    expect(
      resetPasswordSchema.safeParse({ ...base, password: "short1", confirmPassword: "short1" })
        .success,
    ).toBe(false);
    expect(
      resetPasswordSchema.safeParse({
        ...base,
        password: "onlyletterslong",
        confirmPassword: "onlyletterslong",
      }).success,
    ).toBe(false);
    expect(
      resetPasswordSchema.safeParse({
        ...base,
        password: "GoodPassword1",
        confirmPassword: "Different1xx",
      }).success,
    ).toBe(false);
    expect(
      resetPasswordSchema.safeParse({
        ...base,
        password: "GoodPassword1",
        confirmPassword: "GoodPassword1",
      }).success,
    ).toBe(true);
  });
});

describe("resource validation", () => {
  it("rejects training that ends before it starts", () => {
    const r = trainingCreateSchema.safeParse({
      title: "x",
      location: "y",
      startsAt: "2026-01-02T10:00:00Z",
      endsAt: "2026-01-02T09:00:00Z",
    });
    expect(r.success).toBe(false);
  });
  it("joining date and gender are optional", () => {
    expect(playerCreateSchema.parse({ fullName: "A", joinedAt: "", gender: "" })).toMatchObject({
      joinedAt: null,
      gender: null,
    });
    expect(playerCreateSchema.safeParse({ fullName: "A", gender: "MALE" }).success).toBe(true);
    expect(playerCreateSchema.safeParse({ fullName: "A", gender: "X" }).success).toBe(false);
  });
  it("bounds jersey numbers and treats blanks as null", () => {
    expect(
      playerCreateSchema.safeParse({ fullName: "A", joinedAt: "2026-01-01", jerseyNumber: 100 })
        .success,
    ).toBe(false);
    expect(
      playerCreateSchema.parse({
        fullName: "A",
        joinedAt: "2026-01-01",
        jerseyNumber: "",
        phone: "",
      }),
    ).toMatchObject({ jerseyNumber: null, phone: null });
  });
  it("rejects negative scores", () => {
    expect(
      matchCreateSchema.safeParse({
        opponentName: "X",
        location: "Y",
        startsAt: "2026-01-01T10:00:00Z",
        ourScore: -1,
      }).success,
    ).toBe(false);
  });
  it("only accepts https media URLs", () => {
    expect(
      mediaCreateSchema.safeParse({ type: "PHOTO", url: "http://example.com/a.jpg" }).success,
    ).toBe(false);
    expect(mediaCreateSchema.safeParse({ type: "PHOTO", url: "javascript:alert(1)" }).success).toBe(
      false,
    );
    expect(
      mediaCreateSchema.safeParse({ type: "PHOTO", url: "https://example.com/a.jpg" }).success,
    ).toBe(true);
  });
  it("validates time zones and colours", () => {
    expect(settingsUpdateSchema.safeParse({ timezone: "Mars/Olympus" }).success).toBe(false);
    expect(
      settingsUpdateSchema.safeParse({ timezone: "Asia/Kolkata", primaryColor: "#ff5500" }).success,
    ).toBe(true);
    expect(settingsUpdateSchema.safeParse({ primaryColor: "red;}body{display:none" }).success).toBe(
      false,
    );
  });
});

describe("routing helpers", () => {
  it("blocks open redirects", () => {
    expect(safeNextPath("/players")).toBe("/players");
    expect(safeNextPath("//evil.com")).toBeNull();
    expect(safeNextPath("/\\evil.com")).toBeNull();
    expect(safeNextPath("https://evil.com")).toBeNull();
    expect(safeNextPath(undefined)).toBeNull();
  });
  it("sends each role to its home", () => {
    expect(homePathForRole("SUPER_ADMIN")).toBe("/dashboard");
    expect(homePathForRole("TEAM_ADMIN")).toBe("/dashboard");
    expect(homePathForRole("COACH")).toBe("/training");
    expect(homePathForRole("PLAYER")).toBe("/me");
  });
  it("converts brand hex to HSL tokens", () => {
    expect(hexToHslTriplet("#ff0000")).toBe("0 100% 50%");
    expect(hexToHslTriplet("not-a-colour")).toBeNull();
  });
});

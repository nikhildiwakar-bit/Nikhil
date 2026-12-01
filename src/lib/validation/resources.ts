import { z } from "zod";
import {
  dateOnly,
  dateTime,
  emailSchema,
  id,
  optionalInt,
  optionalText,
  requiredText,
} from "./common";

export const ROLES = ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"] as const;
export const POSITIONS = ["HANDLER", "CUTTER", "HYBRID"] as const;
export const PLAYER_STATUSES = ["ACTIVE", "INJURED", "INACTIVE", "ALUMNI"] as const;
export const MATCH_STATUSES = ["SCHEDULED", "LIVE", "COMPLETED", "POSTPONED", "CANCELLED"] as const;
export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "EXCUSED", "LATE"] as const;
export const MEDIA_TYPES = ["PHOTO", "VIDEO"] as const;

const bool = z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean());

// ---- Users ----
export const userCreateSchema = z.object({
  name: requiredText(120),
  email: emailSchema,
  role: z.enum(ROLES),
});
export const userUpdateSchema = z.object({
  name: requiredText(120).optional(),
  role: z.enum(ROLES).optional(),
  isActive: bool.optional(),
});

// ---- Players ----
export const GENDERS = ["MALE", "FEMALE", "OTHER"] as const;
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (v === "" ? null : v), z.enum(values).nullable().optional());
const optionalEmail = z.preprocess((v) => (v === "" ? null : v), emailSchema.nullable().optional());
const optionalDate = z.preprocess((v) => (v === "" ? null : v), dateOnly.nullable().optional());

export const playerCreateSchema = z.object({
  fullName: requiredText(120),
  jerseyNumber: optionalInt(0, 99),
  position: optionalEnum(POSITIONS),
  gender: optionalEnum(GENDERS),
  phone: optionalText(32),
  email: optionalEmail,
  emergencyContact: optionalText(200),
  joinedAt: optionalDate,
  status: z.enum(PLAYER_STATUSES).default("ACTIVE"),
  photoUrl: z.preprocess((v) => (v === "" ? null : v), z.url().max(1000).nullable().optional()),
  /** Also create a login for this player and e-mail an invitation. */
  createAccount: bool.optional(),
});
export const playerUpdateSchema = playerCreateSchema.omit({ createAccount: true }).partial();

/** Fields a player may edit on their own profile. */
export const playerSelfUpdateSchema = z.object({
  photoUrl: z.preprocess((v) => (v === "" ? null : v), z.url().max(1000).nullable().optional()),
  phone: optionalText(32),
  email: optionalEmail,
  emergencyContact: optionalText(200),
});

/** Bulk import: up to 200 rows, validated row by row. */
export const playerImportSchema = z.object({
  rows: z
    .array(playerCreateSchema.omit({ createAccount: true, photoUrl: true }))
    .min(1, "Nothing to import")
    .max(200),
});

// ---- Coaches ----
const responsibilities = z.preprocess(
  (v) =>
    typeof v === "string"
      ? v
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : v,
  z.array(z.string().max(60)).max(20).default([]),
);
export const coachCreateSchema = z.object({
  fullName: requiredText(120),
  email: optionalEmail,
  phone: optionalText(32),
  bio: optionalText(2000),
  responsibilities,
  /** Create a login (role COACH) and e-mail an invitation. Requires e-mail. */
  createAccount: bool.optional(),
});
export const coachUpdateSchema = coachCreateSchema.omit({ createAccount: true }).partial();
export const coachAssignSchema = z.object({ playerIds: z.array(id).max(500) });

// ---- Account (self-service) ----
export const accountUpdateSchema = z
  .object({ name: requiredText(120).optional(), emailNotifications: bool.optional() })
  .refine((d) => d.name !== undefined || d.emailNotifications !== undefined, {
    message: "Nothing to update",
  });

// ---- Training ----
const trainingBase = z.object({
  title: requiredText(120),
  startsAt: dateTime,
  endsAt: dateTime,
  location: requiredText(200),
  notes: optionalText(4000),
  coachId: z.preprocess((v) => (v === "" ? null : v), id.nullable().optional()),
  cancelled: bool.optional(),
});
export const trainingCreateSchema = trainingBase
  .extend({
    /** Create the same session every week for this many weeks (1 = just once). */
    repeatWeeks: optionalInt(1, 26),
  })
  .refine((d) => d.endsAt > d.startsAt, {
    path: ["endsAt"],
    message: "End must be after start",
  });
export const trainingUpdateSchema = trainingBase
  .partial()
  .refine((d) => !d.startsAt || !d.endsAt || d.endsAt > d.startsAt, {
    path: ["endsAt"],
    message: "End must be after start",
  });

export const RSVP_STATUSES = ["GOING", "MAYBE", "NOT_GOING"] as const;
export const rsvpSchema = z.object({ status: z.enum(RSVP_STATUSES), note: optionalText(300) });

export const attendanceReportSchema = z
  .object({
    from: z.preprocess((v) => (v === "" ? undefined : v), dateOnly.optional()),
    to: z.preprocess((v) => (v === "" ? undefined : v), dateOnly.optional()),
  })
  .refine((d) => !d.from || !d.to || d.to >= d.from, {
    path: ["to"],
    message: "End date can't be before start",
  });

export const attendanceBulkSchema = z.object({
  records: z
    .array(z.object({ playerId: id, status: z.enum(ATTENDANCE_STATUSES), note: optionalText(500) }))
    .min(1)
    .max(500),
});

// ---- Matches ----
export const matchCreateSchema = z.object({
  opponentName: requiredText(120),
  startsAt: dateTime,
  location: requiredText(200),
  status: z.enum(MATCH_STATUSES).default("SCHEDULED"),
  round: optionalText(60),
  tournamentId: z.preprocess((v) => (v === "" ? null : v), id.nullable().optional()),
  ourScore: optionalInt(0, 99),
  theirScore: optionalInt(0, 99),
  spiritScore: optionalInt(0, 20),
});
export const matchUpdateSchema = matchCreateSchema.partial();
export const matchScoreSchema = z.object({
  team: z.enum(["us", "them"]),
  delta: z.union([z.literal(1), z.literal(-1)]),
});
export const matchStatusSchema = z.object({ status: z.enum(["SCHEDULED", "LIVE", "COMPLETED"]) });

export const statsBulkSchema = z.object({
  stats: z
    .array(
      z.object({
        playerId: id,
        played: bool.default(true),
        goals: z.coerce.number().int().min(0).max(99).default(0),
        assists: z.coerce.number().int().min(0).max(99).default(0),
        blocks: z.coerce.number().int().min(0).max(99).default(0),
        catches: z.coerce.number().int().min(0).max(999).default(0),
        turnovers: z.coerce.number().int().min(0).max(99).default(0),
        pointsPlayed: z.coerce.number().int().min(0).max(99).optional(),
        oPoints: z.coerce.number().int().min(0).max(99).optional(),
        dPoints: z.coerce.number().int().min(0).max(99).optional(),
        hucks: z.coerce.number().int().min(0).max(99).optional(),
        skies: z.coerce.number().int().min(0).max(99).optional(),
        drops: z.coerce.number().int().min(0).max(99).optional(),
      }),
    )
    .min(1)
    .max(100),
});

// ---- Tournaments ----
const tournamentBase = z.object({
  name: requiredText(160),
  organizer: optionalText(160),
  location: requiredText(200),
  startDate: dateOnly,
  endDate: dateOnly,
  notes: optionalText(4000),
});
export const tournamentCreateSchema = tournamentBase.refine((d) => d.endDate >= d.startDate, {
  path: ["endDate"],
  message: "End date can't be before start",
});
export const tournamentUpdateSchema = tournamentBase
  .partial()
  .refine((d) => !d.startDate || !d.endDate || d.endDate >= d.startDate, {
    path: ["endDate"],
    message: "End date can't be before start",
  });
export const tournamentEntrantSchema = z.object({
  name: requiredText(120),
  pool: optionalText(40),
  isOwnTeam: bool.optional(),
});

// ---- Announcements ----
export const announcementCreateSchema = z.object({
  title: requiredText(160),
  body: requiredText(10000),
  pinned: bool.optional(),
});
export const announcementUpdateSchema = announcementCreateSchema.partial();

// ---- Media ----
export const mediaCreateSchema = z.object({
  type: z.enum(MEDIA_TYPES),
  url: z
    .url("Enter a valid https URL")
    .max(1000)
    .refine((u) => u.startsWith("https://"), "Only https URLs are allowed"),
  caption: optionalText(500),
  matchId: z.preprocess((v) => (v === "" ? null : v), id.nullable().optional()),
  tournamentId: z.preprocess((v) => (v === "" ? null : v), id.nullable().optional()),
});
export const mediaUpdateSchema = z.object({
  caption: optionalText(500),
  approved: bool.optional(),
});

// ---- Settings ----
const color = z.preprocess(
  (v) => (v === "" ? null : v),
  z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #ff5500")
    .nullable()
    .optional(),
);
export const settingsUpdateSchema = z.object({
  teamName: requiredText(80).optional(),
  primaryColor: color,
  accentColor: color,
  logoUrl: z.preprocess((v) => (v === "" ? null : v), z.url().max(1000).nullable().optional()),
  timezone: z
    .string()
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown time zone")
    .optional(),
});

// ---- Live stat tracker ----
export const TRACKED_STATS = [
  "goals",
  "assists",
  "blocks",
  "hucks",
  "skies",
  "catches",
  "drops",
  "turnovers",
] as const;
export type TrackedStat = (typeof TRACKED_STATS)[number];
export const trackPointSchema = z.object({
  line: z
    .array(id)
    .min(1, "Pick the players on the field")
    .max(7, "At most 7 players on the field"),
  start: z.enum(["O", "D"]),
  scoredBy: z.enum(["us", "them"]),
});
export const trackStatSchema = z.object({ playerId: id, stat: z.enum(TRACKED_STATS) });

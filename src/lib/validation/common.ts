import { z } from "zod";

export const id = z.string().min(1).max(64);
export const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );
export const requiredText = (max: number, min = 1) =>
  z.string().trim().min(min, "Required").max(max);
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid e-mail").max(254));
export const optionalInt = (min: number, max: number) =>
  z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.coerce.number().int().min(min).max(max).nullable().optional(),
  );
export const dateTime = z.coerce.date({ error: "Enter a valid date and time" });
export const dateOnly = z.coerce.date({ error: "Enter a valid date" });

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Use at most 128 characters")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Include at least one letter and one number");

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

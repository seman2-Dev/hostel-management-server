import { z } from "zod";
import { BED_ID_REGEX } from "../config/constants";
import { isISODate, isISOMonth } from "../utils/dates";

/** Strips control characters and HTML tags from free text (stored data is plain text only). */
export function cleanText(value: string): string {
  return value
    .normalize("NFC")
// eslint-disable-next-line no-control-regex -- stripping control characters is the point of this pattern
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

/** Plain-text string with length limits applied after cleaning. */
export const text = (max: number, min = 0) =>
  z
    .string()
    .transform(cleanText)
    .pipe(z.string().min(min, min > 0 ? "is required" : undefined).max(max, `at most ${max} characters`));

export const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, "invalid id");
export const isoDate = z.string().refine(isISODate, "must be a valid date (YYYY-MM-DD)");
export const isoMonth = z.string().refine(isISOMonth, "must be a month (YYYY-MM)");
export const bedIdSchema = z.string().regex(BED_ID_REGEX, "invalid bed id");
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be HH:mm");
export const email = z.string().trim().toLowerCase().max(254).email("invalid email");
export const phone = z
  .string()
  .transform(cleanText)
  .pipe(z.string().regex(/^\+?[0-9][0-9\s-]{6,17}$/, "invalid phone number"));
export const flag = z.preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean());

/** Route parameter that must be a 24-hex ObjectId. */
export const idParam = z.object({ id: objectId });

export const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  skip: z.coerce.number().int().min(0).default(0),
});

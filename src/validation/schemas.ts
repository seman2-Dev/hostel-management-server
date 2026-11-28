import { z } from "zod";
import {
  ANNOUNCEMENT_STYLES,
  BILLING_FORMULAS,
  MARKET_CATEGORIES,
  MARKET_UNITS,
  MEAL_TYPES,
  NOTIFICATION_TYPES,
} from "../config/constants";
import { FOOD_IMAGE_REGEX, RECEIPT_REGEX } from "../models";
import { passwordSchema } from "../utils/password";
import { bedIdSchema, email, hhmm, isoDate, isoMonth, objectId, phone, text } from "./common";

/* --------------------------------- auth -------------------------------- */

export const loginBody = z.object({ email, password: z.string().min(1).max(200) }).strict();

export const registerBody = z
  .object({
    name: text(120, 2),
    nameBn: text(120).optional().default(""),
    email,
    phone,
    studentId: text(30, 3),
    department: text(120).optional().default(""),
    password: passwordSchema,
  })
  .strict();

export const refreshBody = z.object({ refreshToken: z.string().max(2000).optional() }).strict().optional();

export const changePasswordBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema }).strict();

/* ------------------------------- residents ----------------------------- */

const residentFields = {
  name: text(120, 2),
  nameBn: text(120).optional().default(""),
  email,
  phone,
  studentId: text(30, 3),
  department: text(120).optional().default(""),
  joinedAt: isoDate.optional(),
};

export const residentBody = z
  .object({
    ...residentFields,
    active: z.boolean().optional(),
    bedId: bedIdSchema.nullable().optional(),
    /** Only used when an admin creates a resident; otherwise a temporary password is generated. */
    password: passwordSchema.optional(),
  })
  .strict();

export const residentListQuery = z.object({
  q: text(80).optional(),
  active: z.enum(["true", "false"]).optional(),
});

export const bedAssignBody = z.object({ bedId: bedIdSchema.nullable() }).strict();
export const activeBody = z.object({ active: z.boolean() }).strict();

/* --------------------------------- meals ------------------------------- */

export const mealToggleBody = z.object({ on: z.boolean() }).strict();

export const bulkMealBody = z
  .discriminatedUnion("scope", [
    z.object({ scope: z.literal("all"), on: z.boolean() }).strict(),
    z.object({ scope: z.literal("floor"), target: z.union([z.literal(1), z.literal(2), z.literal(3)]), on: z.boolean() }).strict(),
    z.object({ scope: z.literal("room"), target: z.number().int().min(100).max(310), on: z.boolean() }).strict(),
  ]);

export const historyQuery = z.object({
  residentId: objectId.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export const rolloverBody = z.object({ force: z.boolean().optional() }).strict().optional();
export const monthQuery = z.object({ month: isoMonth });
export const monthQueryOptional = z.object({ month: isoMonth.optional() });

/* --------------------------------- menus ------------------------------- */

const menuItemBody = z
  .object({
    id: z.string().max(64).optional(),
    mealType: z.enum(MEAL_TYPES),
    nameEn: text(120, 1),
    nameBn: text(120, 1),
    descriptionEn: text(400).optional().default(""),
    descriptionBn: text(400).optional().default(""),
    image: z.string().regex(FOOD_IMAGE_REGEX, "invalid image reference").optional().default(""),
    special: z.boolean().optional().default(false),
  })
  .strict();

export const menuBody = z
  .object({
    id: z.string().max(64).optional(),
    date: isoDate,
    published: z.boolean().optional().default(false),
    items: z.array(menuItemBody).max(40),
  })
  .strict();

export const menuListQuery = z.object({ from: isoDate.optional(), to: isoDate.optional() });
export const publishBody = z.object({ published: z.boolean() }).strict();

/* -------------------------------- ratings ------------------------------ */

export const ratingBody = z
  .object({
    date: isoDate,
    mealType: z.enum(MEAL_TYPES),
    stars: z.number().int().min(1).max(5),
    feedback: text(500).optional().default(""),
  })
  .strict();

export const ratingListQuery = z.object({
  date: isoDate.optional(),
  mealType: z.enum(MEAL_TYPES).optional(),
  stars: z.coerce.number().int().min(1).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const ratingSummaryQuery = z.object({ date: isoDate.optional() });

/* ----------------------------- announcements --------------------------- */

const isoDateTime = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "must be an ISO date-time");

export const announcementBody = z
  .object({
    id: z.string().max(64).optional(),
    titleEn: text(240, 1),
    titleBn: text(240, 1),
    style: z.enum(ANNOUNCEMENT_STYLES).optional().default("GENERAL"),
    priority: z.number().int().min(1).max(5).optional().default(3),
    startsAt: isoDateTime,
    expiresAt: isoDateTime.nullable().optional().default(null),
    scrolling: z.boolean().optional().default(true),
    active: z.boolean().optional().default(true),
  })
  .strict()
  .refine((a) => !a.expiresAt || Date.parse(a.expiresAt) > Date.parse(a.startsAt), { message: "expiry must be after the start time", path: ["expiresAt"] });

export const announcementListQuery = z.object({ all: z.enum(["true", "false"]).optional() });

/* --------------------------------- market ------------------------------ */

export const marketItemBody = z
  .object({
    id: z.string().max(64).optional(),
    nameEn: text(80, 1),
    nameBn: text(80, 1),
    category: z.enum(MARKET_CATEGORIES),
    defaultUnit: z.enum(MARKET_UNITS),
    defaultUnitPrice: z.number().min(0).max(1_000_000),
    isDefault: z.boolean().optional().default(true),
  })
  .strict();

export const purchaseBody = z
  .object({
    id: z.string().max(64).optional(),
    itemId: objectId.nullable().optional().default(null),
    nameEn: text(80, 1),
    nameBn: text(80, 1),
    category: z.enum(MARKET_CATEGORIES),
    quantity: z.number().positive().max(1_000_000),
    unit: z.enum(MARKET_UNITS),
    unitPrice: z.number().min(0).max(1_000_000),
    /** Accepted for compatibility but ignored: the server always computes quantity × unitPrice. */
    totalPrice: z.number().optional(),
    date: isoDate,
    description: text(500).optional().default(""),
    receiptImage: z.string().regex(RECEIPT_REGEX, "invalid receipt reference").nullable().optional().default(null),
  })
  .strict();

export const purchaseListQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  category: z.enum(MARKET_CATEGORIES).optional(),
});

export const marketSummaryQuery = z.object({ date: isoDate.optional() });

/* ------------------------------ notifications -------------------------- */

export const broadcastBody = z
  .object({
    type: z.enum(NOTIFICATION_TYPES).optional().default("ADMIN"),
    titleEn: text(240, 1),
    titleBn: text(240, 1),
  })
  .strict();

/* --------------------------------- settings ---------------------------- */

export const settingsBody = z
  .object({
    hostelNameEn: text(120, 1),
    hostelNameBn: text(120, 1),
    established: z.number().int().min(1800).max(2200),
    mealRate: z.number().min(0).max(100_000),
    billingFormula: z.enum(BILLING_FORMULAS),
    fixedMonthlyCharge: z.number().min(0).max(1_000_000),
    cancelDeadline: hhmm,
    activateDeadline: hhmm,
    autoResetDaily: z.boolean(),
    defaultMealState: z.boolean(),
    currency: z.literal("BDT"),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "no settings supplied");

/* -------------------------------- activity ----------------------------- */

export const activityQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(200),
  before: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "must be an ISO date-time").optional(),
  q: text(80).optional(),
});

export const roomsQuery = z.object({
  floor: z.coerce.number().int().min(1).max(3).optional(),
  q: text(20).optional(),
});

import type { Request } from "express";
import { env } from "../config/env";
import type { ErrorCode } from "./http";

export type Locale = "bn" | "en";

/** Picks the response language from `X-Locale` or `Accept-Language`; falls back to DEFAULT_LOCALE. */
export function localeOf(req: Request): Locale {
  const explicit = req.header("x-locale")?.toLowerCase();
  if (explicit === "bn" || explicit === "en") return explicit;
  const accept = req.header("accept-language")?.toLowerCase() ?? "";
  for (const part of accept.split(",")) {
    const tag = part.trim().split(";")[0] ?? "";
    if (tag.startsWith("bn")) return "bn";
    if (tag.startsWith("en")) return "en";
  }
  return env.DEFAULT_LOCALE;
}

export const MESSAGES: Record<ErrorCode, { en: string; bn: string }> = {
  VALIDATION_ERROR: { en: "Some fields are invalid.", bn: "কিছু তথ্য সঠিক নয়।" },
  UNAUTHENTICATED: { en: "Please sign in to continue.", bn: "চালিয়ে যেতে সাইন ইন করুন।" },
  FORBIDDEN: { en: "You do not have permission to do this.", bn: "এই কাজটি করার অনুমতি আপনার নেই।" },
  NOT_FOUND: { en: "The requested item was not found.", bn: "অনুরোধ করা তথ্যটি পাওয়া যায়নি।" },
  CONFLICT: { en: "This conflicts with existing data.", bn: "এটি বিদ্যমান তথ্যের সাথে সাংঘর্ষিক।" },
  INVALID_CREDENTIALS: { en: "Incorrect email or password.", bn: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।" },
  ACCOUNT_LOCKED: {
    en: "Too many failed attempts. Try again later.",
    bn: "অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।",
  },
  ACCOUNT_INACTIVE: {
    en: "This account is not active. Please contact the hostel office.",
    bn: "এই অ্যাকাউন্টটি সক্রিয় নয়। হোস্টেল অফিসে যোগাযোগ করুন।",
  },
  EMAIL_TAKEN: { en: "This email is already registered.", bn: "এই ইমেইলটি আগেই নিবন্ধিত।" },
  STUDENT_ID_TAKEN: { en: "This student ID is already registered.", bn: "এই শিক্ষার্থী আইডিটি আগেই নিবন্ধিত।" },
  BED_OCCUPIED: { en: "This bed is already assigned to another resident.", bn: "এই বেডটি আগেই অন্য আবাসিককে দেওয়া হয়েছে।" },
  BED_NOT_FOUND: { en: "Bed not found.", bn: "বেড পাওয়া যায়নি।" },
  BED_UNASSIGNED: { en: "This bed has no resident.", bn: "এই বেডে কোনো আবাসিক নেই।" },
  RESIDENT_NOT_FOUND: { en: "Resident not found.", bn: "আবাসিক পাওয়া যায়নি।" },
  NO_RESIDENT_PROFILE: { en: "This account has no resident profile.", bn: "এই অ্যাকাউন্টের কোনো আবাসিক প্রোফাইল নেই।" },
  NO_BED_ASSIGNED: { en: "You have not been assigned a bed yet.", bn: "আপনাকে এখনো কোনো বেড দেওয়া হয়নি।" },
  DEADLINE_PASSED: { en: "The deadline for this change has passed.", bn: "এই পরিবর্তনের সময়সীমা শেষ হয়ে গেছে।" },
  ALREADY_RATED: { en: "You have already rated this meal.", bn: "আপনি এই বেলার খাবারে আগেই রেটিং দিয়েছেন।" },
  MENU_NOT_FOUND: { en: "No published menu for that date.", bn: "ওই তারিখের কোনো প্রকাশিত মেনু নেই।" },
  MENU_EXISTS: { en: "A menu already exists for that date.", bn: "ওই তারিখের মেনু আগেই আছে।" },
  RATING_NOT_ALLOWED: { en: "This meal cannot be rated.", bn: "এই বেলার খাবারে রেটিং দেওয়া যাবে না।" },
  WRONG_PASSWORD: { en: "Current password is incorrect.", bn: "বর্তমান পাসওয়ার্ড সঠিক নয়।" },
  RATE_LIMITED: { en: "Too many requests. Please slow down.", bn: "অনেক বেশি অনুরোধ। একটু ধীরে চেষ্টা করুন।" },
  CSRF_INVALID: { en: "Security check failed. Refresh and try again.", bn: "নিরাপত্তা যাচাই ব্যর্থ। রিফ্রেশ করে আবার চেষ্টা করুন।" },
  UPLOAD_INVALID: { en: "The uploaded file is not allowed.", bn: "আপলোড করা ফাইলটি গ্রহণযোগ্য নয়।" },
  PAYLOAD_TOO_LARGE: { en: "The request is too large.", bn: "অনুরোধটি অনেক বড়।" },
  INVALID_ID: { en: "Invalid identifier.", bn: "আইডিটি সঠিক নয়।" },
  INTERNAL_ERROR: { en: "Something went wrong on the server.", bn: "সার্ভারে সমস্যা হয়েছে।" },
};

export const messageFor = (code: ErrorCode, locale: Locale): string => MESSAGES[code][locale];

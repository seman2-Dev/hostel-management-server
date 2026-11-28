import type { Types } from "mongoose";
import { ALL_ROOM_NUMBERS } from "../config/constants";
import { env } from "../config/env";
import { Bed, MealHistory, Resident, Settings } from "../models";
import { hhmmToMinutes, minutesNowInTz, todayInTz } from "../utils/dates";
import { ApiError } from "../utils/http";
import { getSettings } from "./settings.service";
import { notifyUser } from "./notify.service";

export const today = (now: Date = new Date()): string => todayInTz(env.HOSTEL_TIMEZONE, now);

interface HistoryWrite {
  residentId: Types.ObjectId;
  bedId: string;
  on: boolean;
}

/**
 * Keeps today's per-resident history row in step with the bed's meal status. A day's row holds the
 * latest status, so the monthly count reflects what the resident ended the day with.
 */
export async function recordHistory(entries: HistoryWrite[], date: string = today()): Promise<void> {
  if (entries.length === 0) return;
  await MealHistory.bulkWrite(
    entries.map((e) => ({
      updateOne: {
        filter: { residentId: e.residentId, date },
        update: { $set: { bedId: e.bedId, breakfast: e.on, lunch: e.on, dinner: e.on } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
}

/** Admin: set one bed. Unassigned beds cannot carry a meal status. */
export async function setBedMeal(bedId: string, on: boolean): Promise<{ bedId: string; previous: boolean; mealOn: boolean }> {
  const before = await Bed.findOneAndUpdate({ _id: bedId, residentId: { $ne: null } }, { $set: { mealOn: on } }, { new: false }).lean();
  if (!before || !before.residentId) {
    const exists = await Bed.exists({ _id: bedId });
    throw exists ? new ApiError(409, "BED_UNASSIGNED") : ApiError.notFound("BED_NOT_FOUND");
  }
  await recordHistory([{ residentId: before.residentId, bedId, on }]);
  return { bedId, previous: before.mealOn, mealOn: on };
}

export type BulkScope = { scope: "all" } | { scope: "floor"; target: 1 | 2 | 3 } | { scope: "room"; target: number };

/** Admin: set many beds at once. Only assigned beds are touched; returns how many were targeted. */
export async function bulkSetMeal(target: BulkScope, on: boolean): Promise<{ updated: number; residentIds: Types.ObjectId[] }> {
  const filter: Record<string, unknown> = { residentId: { $ne: null } };
  if (target.scope === "floor") filter.floor = target.target;
  if (target.scope === "room") {
    if (!ALL_ROOM_NUMBERS.includes(target.target)) throw ApiError.notFound("NOT_FOUND");
    filter.roomNumber = target.target;
  }
  const beds = await Bed.find(filter).select("_id residentId").lean();
  if (beds.length === 0) return { updated: 0, residentIds: [] };
  await Bed.updateMany({ _id: { $in: beds.map((b) => b._id) } }, { $set: { mealOn: on } });
  await recordHistory(beds.flatMap((b) => (b.residentId ? [{ residentId: b.residentId, bedId: b._id, on }] : [])));
  return { updated: beds.length, residentIds: beds.flatMap((b) => (b.residentId ? [b.residentId] : [])) };
}

/**
 * Resident: change own meal. Turning OFF must happen before the cancellation deadline and
 * turning ON before the activation deadline (hostel local time) – enforced here, not in the UI.
 */
export async function residentSetOwnMeal(residentId: string, userId: string, on: boolean, now: Date = new Date()): Promise<{ bedId: string; mealOn: boolean }> {
  const resident = await Resident.findById(residentId).select("active").lean();
  if (!resident) throw ApiError.notFound("NO_RESIDENT_PROFILE");
  if (!resident.active) throw ApiError.forbidden("ACCOUNT_INACTIVE");

  const bed = await Bed.findOne({ residentId }).lean();
  if (!bed) throw new ApiError(409, "NO_BED_ASSIGNED");
  if (bed.mealOn === on) return { bedId: bed._id, mealOn: on }; // already in that state – idempotent

  const settings = await getSettings();
  const deadline = on ? settings.activateDeadline : settings.cancelDeadline;
  if (minutesNowInTz(env.HOSTEL_TIMEZONE, now) >= hhmmToMinutes(deadline)) throw ApiError.forbidden("DEADLINE_PASSED");

  await Bed.updateOne({ _id: bed._id, residentId }, { $set: { mealOn: on } });
  await recordHistory([{ residentId: bed.residentId as Types.ObjectId, bedId: bed._id, on }], today(now));
  await notifyUser(userId, {
    type: "MEAL_STATUS",
    titleEn: on ? "Your meal is now ON" : "Your meal is now OFF",
    titleBn: on ? "আপনার মিল এখন চালু" : "আপনার মিল এখন বন্ধ",
  });
  return { bedId: bed._id, mealOn: on };
}

export interface RolloverResult {
  ran: boolean;
  date: string;
  beds: number;
}

/**
 * Daily rollover (idempotent): applies the configured reset rule and writes the new day's history
 * rows. The day is claimed atomically, so several app instances or repeated calls run it once.
 */
export async function runRollover(options: { force?: boolean; now?: Date } = {}): Promise<RolloverResult> {
  const date = today(options.now);
  await getSettings(); // make sure the settings document exists

  if (options.force) {
    await Settings.updateOne({ key: "singleton" }, { $set: { lastRolloverDate: date } });
  } else {
    const claimed = await Settings.findOneAndUpdate({ key: "singleton", lastRolloverDate: { $ne: date } }, { $set: { lastRolloverDate: date } });
    if (!claimed) return { ran: false, date, beds: 0 };
  }

  const settings = await getSettings();
  if (settings.autoResetDaily) {
    await Bed.updateMany({ residentId: { $ne: null } }, { $set: { mealOn: settings.defaultMealState } });
  }
  const beds = await Bed.find({ residentId: { $ne: null } }).select("_id residentId mealOn").lean();
  await recordHistory(
    beds.flatMap((b) => (b.residentId ? [{ residentId: b.residentId, bedId: b._id, on: b.mealOn }] : [])),
    date,
  );
  return { ran: true, date, beds: beds.length };
}

/** Starts the once-a-minute check that triggers the rollover when the local date changes. */
export function startRolloverScheduler(): NodeJS.Timeout {
  const tick = () => {
    runRollover().catch((err) => console.error("[rollover] failed", err));
  };
  tick();
  const timer = setInterval(tick, 60_000);
  timer.unref();
  return timer;
}

import { Router, type Request } from "express";
import { BED_ID_REGEX } from "../config/constants";
import { authOf, optionalAuth, requireAdmin, requireAuth } from "../middleware/auth";
import { Bed, Floor, MealHistory, Resident, Room, User } from "../models";
import { logActivity } from "../services/activity.service";
import { bulkSetMeal, runRollover, setBedMeal, today } from "../services/meal.service";
import { notifyUsers } from "../services/notify.service";
import { addDays, isISODate } from "../utils/dates";
import { ApiError, asyncHandler } from "../utils/http";
import { bulkMealBody, historyQuery, mealToggleBody, roomsQuery, rolloverBody } from "../validation/schemas";

export const hostelRouter = Router();

type BedStatus = "ON" | "OFF" | "UNASSIGNED";

interface BedDoc {
  _id: string;
  roomNumber: number;
  label: string;
  floor: number;
  residentId: unknown;
  mealOn: boolean;
}

/**
 * Shapes a bed like the frontend `Bed` type plus a server-computed `status`
 * (a deactivated resident shows as UNASSIGNED/gray). Anonymous callers still get the correct
 * colours but never a resident id: they receive the opaque marker "occupied".
 */
function shapeBed(bed: BedDoc, activeResidents: Set<string>, authenticated: boolean) {
  const rid = bed.residentId ? String(bed.residentId) : null;
  const usable = rid !== null && activeResidents.has(rid);
  const status: BedStatus = !usable ? "UNASSIGNED" : bed.mealOn ? "ON" : "OFF";
  return {
    id: bed._id,
    roomNumber: bed.roomNumber,
    label: bed.label,
    floor: bed.floor,
    residentId: rid === null ? null : authenticated ? rid : "occupied",
    mealOn: rid !== null && bed.mealOn,
    status,
  };
}

async function loadRooms(authenticated: boolean, filter: { floor?: number; q?: string | undefined } = {}) {
  const roomFilter: Record<string, unknown> = {};
  if (filter.floor) roomFilter.floor = filter.floor;
  const rooms = await Room.find(roomFilter).sort({ floor: 1, position: 1 }).lean();
  const wanted = filter.q ? rooms.filter((r) => String(r.number).includes(filter.q as string)) : rooms;
  const numbers = wanted.map((r) => r.number);
  const beds = await Bed.find({ roomNumber: { $in: numbers } }).sort({ roomNumber: 1, label: 1 }).lean();

  const residentIds = beds.flatMap((b) => (b.residentId ? [b.residentId] : []));
  const active = await Resident.find({ _id: { $in: residentIds }, active: true }).select("_id").lean();
  const activeSet = new Set(active.map((r) => String(r._id)));

  return wanted.map((room) => ({
    number: room.number,
    floor: room.floor,
    position: room.position, // 0 = west … 9 = east
    beds: beds.filter((b) => b.roomNumber === room.number).map((b) => shapeBed(b as BedDoc, activeSet, authenticated)),
  }));
}

hostelRouter.get(
  "/floors",
  asyncHandler(async (_req, res) => {
    const [floors, rooms] = await Promise.all([Floor.find().sort({ number: 1 }), Room.aggregate<{ _id: number; n: number }>([{ $group: { _id: "$floor", n: { $sum: 1 } } }])]);
    const counts = new Map(rooms.map((r) => [r._id, r.n]));
    res.json(floors.map((f) => ({ ...f.toJSON(), roomCount: counts.get(f.number) ?? 0 })));
  }),
);

/** All rooms in west→east order per floor, optionally filtered by floor and room-number search. */
hostelRouter.get(
  "/rooms",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const q = roomsQuery.parse(req.query);
    res.json(await loadRooms(Boolean(req.auth), q));
  }),
);

hostelRouter.get(
  "/rooms/:number",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const n = Number(req.params.number);
    if (!Number.isInteger(n)) throw ApiError.notFound();
    const [room] = await loadRooms(Boolean(req.auth), { q: String(n) }).then((list) => list.filter((r) => r.number === n));
    if (!room) throw ApiError.notFound();
    res.json(room);
  }),
);

/* ---------------------------- meal control (admin) ---------------------- */

async function residentUserIds(residentIds: unknown[]) {
  const users = await User.find({ residentId: { $in: residentIds } }).select("_id").lean();
  return users.map((u) => u._id);
}

hostelRouter.patch(
  "/beds/:bedId/meal",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const bedId = String(req.params.bedId);
    if (!BED_ID_REGEX.test(bedId)) throw ApiError.notFound("BED_NOT_FOUND");
    const { on } = mealToggleBody.parse(req.body);
    const result = await setBedMeal(bedId, on);
    await logActivity(authOf(req), "bedMeal", result.previous ? "ON" : "OFF", on ? "ON" : "OFF", { bed: bedId });
    const bed = await Bed.findById(bedId).select("residentId").lean();
    if (bed?.residentId && result.previous !== on) {
      await notifyUsers(await residentUserIds([bed.residentId]), {
        type: "MEAL_STATUS",
        titleEn: on ? "The hostel office turned your meal ON" : "The hostel office turned your meal OFF",
        titleBn: on ? "হোস্টেল অফিস আপনার মিল চালু করেছে" : "হোস্টেল অফিস আপনার মিল বন্ধ করেছে",
      });
    }
    res.json({ bedId, mealOn: on });
  }),
);

hostelRouter.post(
  "/meals/bulk",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = bulkMealBody.parse(req.body);
    const target = body.scope === "all" ? ({ scope: "all" } as const) : body.scope === "floor" ? ({ scope: "floor", target: body.target } as const) : ({ scope: "room", target: body.target } as const);
    const { updated, residentIds } = await bulkSetMeal(target, body.on);
    await logActivity(authOf(req), "bulkMeal", body.on ? "OFF" : "ON", `${body.on ? "ON" : "OFF"} × ${updated}`, { scope: body.scope });
    await notifyUsers(await residentUserIds(residentIds), {
      type: "MEAL_STATUS",
      titleEn: body.on ? "The hostel office turned your meal ON" : "The hostel office turned your meal OFF",
      titleBn: body.on ? "হোস্টেল অফিস আপনার মিল চালু করেছে" : "হোস্টেল অফিস আপনার মিল বন্ধ করেছে",
    });
    res.json({ updated });
  }),
);

/** Applies the daily reset rule now (the scheduler normally does this at midnight, hostel time). */
hostelRouter.post(
  "/meals/rollover",
  requireAdmin,
  asyncHandler(async (req, res) => {
    rolloverBody.parse(req.body);
    res.json(await runRollover({ force: true }));
  }),
);

/** Meal history rows. Residents only ever see their own; admins may pass any residentId. */
hostelRouter.get(
  "/meals/history",
  requireAuth,
  asyncHandler(async (req: Request, res) => {
    const q = historyQuery.parse(req.query);
    const me = authOf(req);
    const to = q.to ?? today();
    const from = q.from ?? addDays(to, -29);
    if (!isISODate(from) || !isISODate(to) || from > to) throw ApiError.badRequest();

    const filter: Record<string, unknown> = { date: { $gte: from, $lte: to } };
    if (me.role === "RESIDENT") {
      if (!me.residentId) throw ApiError.notFound("NO_RESIDENT_PROFILE");
      if (q.residentId && q.residentId !== me.residentId) throw ApiError.forbidden();
      filter.residentId = me.residentId;
    } else if (q.residentId) {
      filter.residentId = q.residentId;
    }
    const rows = await MealHistory.find(filter).sort({ date: -1 }).limit(5000);
    res.json(rows);
  }),
);

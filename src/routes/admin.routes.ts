import mongoose from "mongoose";
import { Router } from "express";
import { authOf, requireAdmin, requireAuth } from "../middleware/auth";
import { ActivityLog, Notification, Settings, User } from "../models";
import { logActivity } from "../services/activity.service";
import { today } from "../services/meal.service";
import { notifyUsers } from "../services/notify.service";
import { adminStats, monthlyReport, publicStats } from "../services/report.service";
import { getSettings } from "../services/settings.service";
import { ApiError, asyncHandler } from "../utils/http";
import { idParam } from "../validation/common";
import { activityQuery, broadcastBody, monthQuery, settingsBody } from "../validation/schemas";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ------------------------------ notifications ---------------------------- */

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(await Notification.find({ userId: authOf(req).id }).sort({ createdAt: -1 }).limit(100));
  }),
);

notificationsRouter.post(
  "/read-all",
  asyncHandler(async (req, res) => {
    await Notification.updateMany({ userId: authOf(req).id, read: false }, { $set: { read: true } });
    res.status(204).end();
  }),
);

/** Users can only mark their OWN notifications – the owner is part of the query. */
notificationsRouter.patch(
  "/:id/read",
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const updated = await Notification.findOneAndUpdate({ _id: id, userId: authOf(req).id }, { $set: { read: true } }, { new: true });
    if (!updated) throw ApiError.notFound();
    res.json(updated);
  }),
);

/** Admin notice / payment reminder to every active resident. */
notificationsRouter.post(
  "/broadcast",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = broadcastBody.parse(req.body);
    const users = await User.find({ role: "RESIDENT", active: true }).select("_id").lean();
    await notifyUsers(users.map((u) => u._id), { type: body.type, titleEn: body.titleEn, titleBn: body.titleBn });
    res.status(202).json({ sent: users.length });
  }),
);

/* ------------------------------- activity log ---------------------------- */

export const activityRouter = Router();

activityRouter.get(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const q = activityQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.before) filter.createdAt = { $lt: new Date(q.before) };
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), "i");
      filter.$or = [{ adminName: rx }, { action: rx }, { previousValue: rx }, { newValue: rx }];
    }
    res.json(await ActivityLog.find(filter).sort({ createdAt: -1 }).limit(q.limit));
  }),
);

/* --------------------------------- settings ------------------------------- */

export const settingsRouter = Router();

/** Settings hold nothing secret (names, rates, deadlines), so residents and the public site can read them. */
settingsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(await getSettings());
  }),
);

settingsRouter.patch(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const patch = settingsBody.parse(req.body);
    const before = await getSettings();
    await Settings.findOneAndUpdate({ key: "singleton" }, { $set: patch }, { runValidators: true });
    const after = await getSettings();

    const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => before[k] !== after[k]);
    if (changed.includes("mealRate")) await logActivity(authOf(req), "mealRateUpdated", String(before.mealRate), String(after.mealRate));
    const others = changed.filter((k) => k !== "mealRate");
    if (others.length) {
      await logActivity(authOf(req), "settingsUpdated", others.map((k) => `${k}=${String(before[k])}`).join(", "), others.map((k) => `${k}=${String(after[k])}`).join(", "));
    }
    res.json(after);
  }),
);

/* ------------------------------ reports & stats --------------------------- */

export const reportsRouter = Router();

reportsRouter.get(
  "/monthly",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { month } = monthQuery.parse(req.query);
    res.json(await monthlyReport(month));
  }),
);

export const statsRouter = Router();
statsRouter.get(
  "/public",
  asyncHandler(async (_req, res) => {
    res.json(await publicStats());
  }),
);
statsRouter.get(
  "/admin",
  requireAdmin,
  asyncHandler(async (_req, res) => {
    res.json({ date: today(), ...(await adminStats()) });
  }),
);

/* ---------------------------------- health ------------------------------- */

export const healthRouter = Router();
healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok" });
});
healthRouter.get(
  "/ready",
  asyncHandler(async (_req, res) => {
    const ok = mongoose.connection.readyState === 1;
    if (ok) await mongoose.connection.db?.admin().ping();
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "unavailable" });
  }),
);

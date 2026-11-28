import type { Types } from "mongoose";
import { ADMIN_ROLES, type NOTIFICATION_TYPES } from "../config/constants";
import { Notification, User } from "../models";

export interface NotificationPayload {
  type: (typeof NOTIFICATION_TYPES)[number];
  titleEn: string;
  titleBn: string;
}

type Id = Types.ObjectId | string;

/** Best-effort: a notification failure must never fail the action that triggered it. */
async function safely(task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch (err) {
    console.error("[notify] failed", err);
  }
}

export const notifyUser = (userId: Id, payload: NotificationPayload): Promise<void> =>
  safely(() => Notification.create({ userId, ...payload }));

export const notifyUsers = (userIds: Id[], payload: NotificationPayload): Promise<void> =>
  userIds.length === 0 ? Promise.resolve() : safely(() => Notification.insertMany(userIds.map((userId) => ({ userId, ...payload })), { ordered: false }));

export async function notifyActiveResidents(payload: NotificationPayload): Promise<void> {
  await safely(async () => {
    const users = await User.find({ role: "RESIDENT", active: true }).select("_id").lean();
    await notifyUsers(users.map((u) => u._id), payload);
  });
}

export async function notifyAdmins(payload: NotificationPayload): Promise<void> {
  await safely(async () => {
    const users = await User.find({ role: { $in: ADMIN_ROLES }, active: true }).select("_id").lean();
    await notifyUsers(users.map((u) => u._id), payload);
  });
}

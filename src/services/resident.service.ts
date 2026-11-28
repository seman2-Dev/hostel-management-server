import type { Types } from "mongoose";
import { Bed, Notification, RefreshToken, Resident, User, type IResident } from "../models";
import { ApiError } from "../utils/http";
import { generateTemporaryPassword, hashPassword } from "../utils/password";
import { getSettings } from "./settings.service";
import { revokeAllSessions } from "./auth.service";
import { today } from "./meal.service";

export interface ResidentInput {
  name: string;
  nameBn: string;
  email: string;
  phone: string;
  studentId: string;
  department: string;
  joinedAt?: string;
}

/**
 * Moves a resident to `bedId` (or frees their bed when null).
 * The bed is claimed with a conditional atomic update, and a unique index on Bed.residentId
 * guarantees a bed holds one resident and a resident holds one bed, even under concurrent requests.
 */
export async function assignBed(residentId: string, bedId: string | null): Promise<{ previous: string | null; current: string | null }> {
  const resident = await Resident.findById(residentId);
  if (!resident) throw ApiError.notFound("RESIDENT_NOT_FOUND");
  const previous = resident.bedId;
  if (previous === bedId) return { previous, current: bedId };

  const settings = await getSettings();
  let previousMealOn = false;

  // Free the old bed first: Bed.residentId is unique, so one resident cannot hold two beds at once.
  if (previous) {
    const old = await Bed.findOneAndUpdate({ _id: previous, residentId: resident._id }, { $set: { residentId: null, mealOn: false } }, { new: false }).lean();
    previousMealOn = old?.mealOn ?? false;
  }

  if (bedId) {
    const claimed = await Bed.findOneAndUpdate({ _id: bedId, residentId: null }, { $set: { residentId: resident._id, mealOn: settings.defaultMealState } }, { new: true }).lean();
    if (!claimed) {
      if (previous) await Bed.updateOne({ _id: previous, residentId: null }, { $set: { residentId: resident._id, mealOn: previousMealOn } }); // roll back
      throw (await Bed.exists({ _id: bedId })) ? new ApiError(409, "BED_OCCUPIED") : ApiError.notFound("BED_NOT_FOUND");
    }
  }

  try {
    resident.bedId = bedId;
    await resident.save();
  } catch (err) {
    if (bedId) await Bed.updateOne({ _id: bedId, residentId: resident._id }, { $set: { residentId: null, mealOn: false } });
    if (previous) await Bed.updateOne({ _id: previous, residentId: null }, { $set: { residentId: resident._id, mealOn: previousMealOn } });
    throw err;
  }
  return { previous, current: bedId };
}

export async function setResidentActive(residentId: string, active: boolean): Promise<{ previous: boolean }> {
  const resident = await Resident.findById(residentId);
  if (!resident) throw ApiError.notFound("RESIDENT_NOT_FOUND");
  const previous = resident.active;
  resident.active = active;
  await resident.save();
  const user = await User.findOneAndUpdate({ residentId: resident._id }, { $set: { active } });
  if (user && !active) await revokeAllSessions(user._id); // deactivation ends existing sessions
  return { previous };
}

export interface CreatedResident {
  resident: IResident & { _id: Types.ObjectId };
  temporaryPassword?: string;
}

/** Creates the resident profile and the login account together; undoes the profile if the account fails. */
export async function createResident(input: ResidentInput & { password?: string; active?: boolean }): Promise<CreatedResident> {
  const temporaryPassword = input.password ? undefined : generateTemporaryPassword();
  const passwordHash = await hashPassword(input.password ?? (temporaryPassword as string));
  const active = input.active ?? true;

  const resident = await Resident.create({
    name: input.name,
    nameBn: input.nameBn,
    email: input.email,
    phone: input.phone,
    studentId: input.studentId,
    department: input.department,
    active,
    bedId: null,
    joinedAt: input.joinedAt ?? today(),
  });

  try {
    await User.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: "RESIDENT",
      active,
      residentId: resident._id,
      mustChangePassword: Boolean(temporaryPassword),
    });
  } catch (err) {
    await Resident.deleteOne({ _id: resident._id });
    throw err;
  }
  return { resident: resident.toObject() as IResident & { _id: Types.ObjectId }, ...(temporaryPassword ? { temporaryPassword } : {}) };
}

export async function updateResidentDetails(residentId: string, input: ResidentInput): Promise<IResident & { _id: Types.ObjectId }> {
  const resident = await Resident.findById(residentId);
  if (!resident) throw ApiError.notFound("RESIDENT_NOT_FOUND");
  resident.name = input.name;
  resident.nameBn = input.nameBn;
  resident.email = input.email;
  resident.phone = input.phone;
  resident.studentId = input.studentId;
  resident.department = input.department;
  if (input.joinedAt) resident.joinedAt = input.joinedAt;
  await resident.save();
  await User.updateOne({ residentId: resident._id }, { $set: { name: input.name, email: input.email } });
  return resident.toObject() as IResident & { _id: Types.ObjectId };
}

/** Removes the resident and their login; meal history is kept for billing records. */
export async function removeResident(residentId: string): Promise<{ name: string; bedId: string | null }> {
  const resident = await Resident.findById(residentId);
  if (!resident) throw ApiError.notFound("RESIDENT_NOT_FOUND");
  if (resident.bedId) await Bed.updateOne({ _id: resident.bedId, residentId: resident._id }, { $set: { residentId: null, mealOn: false } });
  const user = await User.findOne({ residentId: resident._id }).select("_id");
  if (user) {
    await RefreshToken.deleteMany({ userId: user._id });
    await Notification.deleteMany({ userId: user._id });
    await User.deleteOne({ _id: user._id });
  }
  await Resident.deleteOne({ _id: resident._id });
  return { name: resident.name, bedId: resident.bedId };
}

export async function resetResidentPassword(residentId: string): Promise<string> {
  const user = await User.findOne({ residentId });
  if (!user) throw ApiError.notFound("RESIDENT_NOT_FOUND");
  const temporary = generateTemporaryPassword();
  user.passwordHash = await hashPassword(temporary);
  user.mustChangePassword = true;
  user.failedLoginCount = 0;
  user.lockUntil = null;
  await user.save();
  await revokeAllSessions(user._id);
  return temporary;
}

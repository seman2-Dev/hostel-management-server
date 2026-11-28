import { Router } from "express";
import { authOf, requireAdmin, requireAuth } from "../middleware/auth";
import { Bed, Resident } from "../models";
import { logActivity } from "../services/activity.service";
import {
  assignBed,
  createResident,
  removeResident,
  resetResidentPassword,
  setResidentActive,
  updateResidentDetails,
  type ResidentInput,
} from "../services/resident.service";
import { ApiError, asyncHandler } from "../utils/http";
import { activeBody, bedAssignBody, residentBody, residentListQuery } from "../validation/schemas";
import { idParam } from "../validation/common";

export const residentsRouter = Router();

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Minimal directory for signed-in users (name + bed only – no phone or email), used by the
 * room/bed panel. Anonymous visitors never receive resident names.
 */
residentsRouter.get(
  "/directory",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const residents = await Resident.find({ active: true, bedId: { $ne: null } }).select("name nameBn bedId").lean();
    res.json(residents.map((r) => ({ id: String(r._id), name: r.name, nameBn: r.nameBn, bedId: r.bedId })));
  }),
);

residentsRouter.get(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const q = residentListQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.active) filter.active = q.active === "true";
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), "i"); // user text is escaped, never used as a pattern
      filter.$or = [{ name: rx }, { nameBn: rx }, { email: rx }, { studentId: rx }, { phone: rx }, { bedId: rx }];
    }
    res.json(await Resident.find(filter).sort({ name: 1 }).limit(1000));
  }),
);

residentsRouter.get(
  "/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const resident = await Resident.findById(id);
    if (!resident) throw ApiError.notFound("RESIDENT_NOT_FOUND");
    res.json(resident);
  }),
);

type Body = ReturnType<typeof residentBody.parse>;

function detailsOf(b: Body): ResidentInput {
  return {
    name: b.name,
    nameBn: b.nameBn,
    email: b.email,
    phone: b.phone,
    studentId: b.studentId,
    department: b.department,
    ...(b.joinedAt ? { joinedAt: b.joinedAt } : {}),
  };
}

async function createFromBody(req: Parameters<typeof authOf>[0], body: Body) {
  const created = await createResident({ ...detailsOf(body), ...(body.password ? { password: body.password } : {}), active: body.active ?? true });
  const id = String(created.resident._id);
  if (body.bedId) {
    try {
      await assignBed(id, body.bedId);
    } catch (err) {
      await removeResident(id); // do not leave a half-created resident behind
      throw err;
    }
  }
  await logActivity(authOf(req), "residentAdded", "—", body.name, { name: body.name });
  if (body.bedId) await logActivity(authOf(req), "residentAssigned", "Vacant", "Assigned", { bed: body.bedId });
  const resident = await Resident.findById(id);
  return { ...resident?.toJSON(), ...(created.temporaryPassword ? { temporaryPassword: created.temporaryPassword } : {}) };
}

async function updateFromBody(req: Parameters<typeof authOf>[0], id: string, body: Body) {
  const existing = await Resident.findById(id);
  if (!existing) throw ApiError.notFound("RESIDENT_NOT_FOUND");
  const previousName = existing.name;

  await updateResidentDetails(id, detailsOf(body));
  await logActivity(authOf(req), "residentUpdated", previousName, body.name, { name: body.name });

  if (body.active !== undefined && body.active !== existing.active) {
    await setResidentActive(id, body.active);
    await logActivity(authOf(req), "accountStatus", existing.active ? "Active" : "Inactive", body.active ? "Active" : "Inactive");
  }
  if (body.bedId !== undefined && body.bedId !== existing.bedId) {
    const { previous, current } = await assignBed(id, body.bedId);
    await logActivity(authOf(req), "bedAssignment", previous ?? "Vacant", current ?? "Vacant");
  }
  return Resident.findById(id);
}

residentsRouter.post(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    res.status(201).json(await createFromBody(req, residentBody.parse(req.body)));
  }),
);

/**
 * Upsert used by the frontend's `saveResident`. A real ObjectId updates that resident (404 if it
 * does not exist); any other id (the client's temporary id for a new record) creates one.
 */
residentsRouter.put(
  "/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = residentBody.parse(req.body);
    const id = String(req.params.id);
    if (!OBJECT_ID.test(id)) return void res.status(201).json(await createFromBody(req, body));
    res.json(await updateFromBody(req, id, body));
  }),
);

residentsRouter.delete(
  "/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const removed = await removeResident(id);
    await logActivity(authOf(req), "residentRemoved", removed.bedId ?? "—", "Removed", { name: removed.name });
    res.status(204).end();
  }),
);

residentsRouter.patch(
  "/:id/bed",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { bedId } = bedAssignBody.parse(req.body);
    const { previous, current } = await assignBed(id, bedId);
    if (previous !== current) await logActivity(authOf(req), "bedAssignment", previous ?? "Vacant", current ?? "Vacant");
    const bed = current ? await Bed.findById(current).lean() : null;
    res.json({ bedId: current, mealOn: bed?.mealOn ?? false });
  }),
);

residentsRouter.patch(
  "/:id/active",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { active } = activeBody.parse(req.body);
    const { previous } = await setResidentActive(id, active);
    if (previous !== active) await logActivity(authOf(req), "accountStatus", previous ? "Active" : "Inactive", active ? "Active" : "Inactive");
    res.json({ active });
  }),
);

/** Issues a one-time temporary password (shown once) and forces a change at next login. */
residentsRouter.post(
  "/:id/reset-password",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const temporaryPassword = await resetResidentPassword(id);
    await logActivity(authOf(req), "passwordReset", "—", "—");
    res.json({ temporaryPassword });
  }),
);

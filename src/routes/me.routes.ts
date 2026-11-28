import { Router } from "express";
import { authOf, requireResident } from "../middleware/auth";
import { Bed, Resident } from "../models";
import { residentSetOwnMeal, today } from "../services/meal.service";
import { residentMonthSummary } from "../services/report.service";
import { ApiError, asyncHandler } from "../utils/http";
import { mealToggleBody, monthQueryOptional } from "../validation/schemas";

export const meRouter = Router();
meRouter.use(requireResident);

function residentIdOf(req: Parameters<typeof authOf>[0]): string {
  const id = authOf(req).residentId;
  if (!id) throw ApiError.notFound("NO_RESIDENT_PROFILE");
  return id;
}

/** The caller's own resident record and bed. Nothing here accepts an id from the client. */
meRouter.get(
  "/profile",
  asyncHandler(async (req, res) => {
    const residentId = residentIdOf(req);
    const [resident, bed] = await Promise.all([Resident.findById(residentId), Bed.findOne({ residentId }).lean()]);
    if (!resident) throw ApiError.notFound("NO_RESIDENT_PROFILE");
    res.json({
      resident,
      bed: bed ? { id: bed._id, roomNumber: bed.roomNumber, label: bed.label, floor: bed.floor, residentId, mealOn: bed.mealOn } : null,
    });
  }),
);

meRouter.patch(
  "/meal",
  asyncHandler(async (req, res) => {
    const { on } = mealToggleBody.parse(req.body);
    res.json(await residentSetOwnMeal(residentIdOf(req), authOf(req).id, on));
  }),
);

meRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const { month } = monthQueryOptional.parse(req.query);
    res.json(await residentMonthSummary(residentIdOf(req), month ?? today().slice(0, 7)));
  }),
);

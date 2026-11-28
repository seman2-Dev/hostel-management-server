import { Router } from "express";
import { MEAL_TYPES } from "../config/constants";
import { authOf, requireAdmin, requireResident } from "../middleware/auth";
import { DailyMenu, FoodRating, Resident } from "../models";
import { today } from "../services/meal.service";
import { round2 } from "../utils/billing";
import { addDays } from "../utils/dates";
import { ApiError, asyncHandler } from "../utils/http";
import { ratingBody, ratingListQuery, ratingSummaryQuery } from "../validation/schemas";

export const ratingsRouter = Router();

/** How many past days a meal can still be rated. */
const RATING_WINDOW_DAYS = 7;

/**
 * Residents rate a meal of a published menu, once. The "one rating per resident per meal" rule is
 * enforced by a unique database index, so concurrent double-submits cannot create duplicates.
 */
ratingsRouter.post(
  "/",
  requireResident,
  asyncHandler(async (req, res) => {
    const body = ratingBody.parse(req.body);
    const now = today();
    if (body.date > now || body.date < addDays(now, -RATING_WINDOW_DAYS)) throw ApiError.badRequest("RATING_NOT_ALLOWED");

    const menu = await DailyMenu.findOne({ date: body.date, published: true });
    if (!menu) throw ApiError.notFound("MENU_NOT_FOUND");
    if (!menu.items.some((i) => i.mealType === body.mealType)) throw ApiError.badRequest("RATING_NOT_ALLOWED");

    const residentId = authOf(req).residentId;
    const resident = residentId ? await Resident.findById(residentId).select("name active").lean() : null;
    if (!resident) throw ApiError.notFound("NO_RESIDENT_PROFILE");

    const rating = await FoodRating.create({
      residentId,
      residentName: resident.name, // taken from the account, never from the request
      date: body.date,
      mealType: body.mealType,
      stars: body.stars,
      feedback: body.feedback,
    });
    res.status(201).json(rating);
  }),
);

ratingsRouter.get(
  "/mine",
  requireResident,
  asyncHandler(async (req, res) => {
    res.json(await FoodRating.find({ residentId: authOf(req).residentId }).sort({ createdAt: -1 }).limit(500));
  }),
);

/** Admin review of all ratings and written feedback. */
ratingsRouter.get(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const q = ratingListQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.date) filter.date = q.date;
    if (q.mealType) filter.mealType = q.mealType;
    if (q.stars) filter.stars = q.stars;
    res.json(await FoodRating.find(filter).sort({ createdAt: -1 }).limit(q.limit));
  }),
);

/** Public averages and counts for a date (default: today). */
ratingsRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const { date = today() } = ratingSummaryQuery.parse(req.query);
    const agg = await FoodRating.aggregate<{ _id: string; average: number; count: number }>([
      { $match: { date } },
      { $group: { _id: "$mealType", average: { $avg: "$stars" }, count: { $sum: 1 } } },
    ]);
    const byMeal = new Map(agg.map((a) => [a._id, a]));
    const meals = MEAL_TYPES.map((mealType) => ({
      mealType,
      average: round2(byMeal.get(mealType)?.average ?? 0),
      count: byMeal.get(mealType)?.count ?? 0,
    }));
    const total = meals.reduce((s, m) => s + m.count, 0);
    const weighted = meals.reduce((s, m) => s + m.average * m.count, 0);
    res.json({ date, overall: { average: total ? round2(weighted / total) : 0, count: total }, meals });
  }),
);

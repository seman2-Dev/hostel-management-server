import { FLOOR_NUMBERS, MARKET_CATEGORIES, MEAL_TYPES } from "../config/constants";
import { Bed, FoodRating, MarketPurchase, MealHistory, Resident, Room } from "../models";
import { calculateMealCost, hasAnyMeal, mealsInDay, round2 } from "../utils/billing";
import { addDays, eachDay, monthRange } from "../utils/dates";
import { getSettings } from "./settings.service";
import { today } from "./meal.service";

/** Full monthly report for admins: per-resident meals and bills, daily meals, market costs. */
export async function monthlyReport(month: string) {
  const { from, to } = monthRange(month);
  const settings = await getSettings();
  const [residents, history, purchases] = await Promise.all([
    Resident.find().sort({ name: 1 }).lean(),
    MealHistory.find({ date: { $gte: from, $lte: to } }).lean(),
    MarketPurchase.find({ date: { $gte: from, $lte: to } }).lean(),
  ]);

  const byResident = new Map<string, { meals: number; days: number }>();
  const dailyMeals = new Map<string, number>();
  for (const h of history) {
    const key = String(h.residentId);
    const cur = byResident.get(key) ?? { meals: 0, days: 0 };
    cur.meals += mealsInDay(h);
    cur.days += hasAnyMeal(h) ? 1 : 0;
    byResident.set(key, cur);
    dailyMeals.set(h.date, (dailyMeals.get(h.date) ?? 0) + mealsInDay(h));
  }

  const rows = residents
    .map((r) => {
      const t = byResident.get(String(r._id)) ?? { meals: 0, days: 0 };
      return {
        residentId: String(r._id),
        name: r.name,
        nameBn: r.nameBn,
        bedId: r.bedId,
        active: r.active,
        meals: t.meals,
        daysWithMeals: t.days,
        cost: calculateMealCost(t.meals, t.days, settings),
      };
    })
    .filter((r) => r.active || r.meals > 0);

  const totalMeals = rows.reduce((s, r) => s + r.meals, 0);
  const totalBilled = round2(rows.reduce((s, r) => s + r.cost, 0));

  const marketTotal = round2(purchases.reduce((s, p) => s + p.totalPrice, 0));
  const byCategory = MARKET_CATEGORIES.map((category) => ({
    category,
    total: round2(purchases.filter((p) => p.category === category).reduce((s, p) => s + p.totalPrice, 0)),
  })).filter((c) => c.total > 0);
  const marketDaily = new Map<string, number>();
  for (const p of purchases) marketDaily.set(p.date, round2((marketDaily.get(p.date) ?? 0) + p.totalPrice));

  const lastDay = to < today() ? to : today() < from ? from : today();
  const daysElapsed = Math.max(1, eachDay(from, lastDay).length);

  return {
    month,
    from,
    to,
    billing: { formula: settings.billingFormula, mealRate: settings.mealRate, fixedMonthlyCharge: settings.fixedMonthlyCharge, currency: settings.currency },
    totals: {
      meals: totalMeals,
      billed: totalBilled,
      marketCost: marketTotal,
      marketCostPerMeal: totalMeals > 0 ? round2(marketTotal / totalMeals) : 0,
      averageDailyMarketCost: round2(marketTotal / daysElapsed),
      purchaseCount: purchases.length,
    },
    residents: rows,
    dailyMeals: eachDay(from, to).map((date) => ({ date, meals: dailyMeals.get(date) ?? 0 })),
    market: {
      byCategory,
      daily: eachDay(from, to).map((date) => ({ date, total: marketDaily.get(date) ?? 0 })),
    },
  };
}

/** A resident's own month: history rows, meal count and bill. */
export async function residentMonthSummary(residentId: string, month: string) {
  const { from, to } = monthRange(month);
  const settings = await getSettings();
  const history = await MealHistory.find({ residentId, date: { $gte: from, $lte: to } }).sort({ date: -1 }).lean();
  const meals = history.reduce((s, h) => s + mealsInDay(h), 0);
  const days = history.filter(hasAnyMeal).length;
  return {
    month,
    meals,
    daysWithMeals: days,
    cost: calculateMealCost(meals, days, settings),
    billing: { formula: settings.billingFormula, mealRate: settings.mealRate, fixedMonthlyCharge: settings.fixedMonthlyCharge, currency: settings.currency },
    history: history.map((h) => ({
      id: String(h._id),
      residentId: String(h.residentId),
      bedId: h.bedId,
      date: h.date,
      breakfast: h.breakfast,
      lunch: h.lunch,
      dinner: h.dinner,
    })),
  };
}

async function bedCounts() {
  const [floorsBeds, active, inactive] = await Promise.all([
    Bed.aggregate<{ _id: number; total: number; occupied: number }>([
      { $group: { _id: "$floor", total: { $sum: 1 }, occupied: { $sum: { $cond: [{ $ne: ["$residentId", null] }, 1, 0] } } } },
      { $sort: { _id: 1 } },
    ]),
    Bed.countDocuments({ residentId: { $ne: null }, mealOn: true }),
    Bed.countDocuments({ residentId: { $ne: null }, mealOn: false }),
  ]);
  return { floorsBeds, active, inactive };
}

async function marketSums() {
  const date = today();
  const month = date.slice(0, 7);
  const [dayAgg, monthAgg] = await Promise.all([
    MarketPurchase.aggregate<{ total: number }>([{ $match: { date } }, { $group: { _id: null, total: { $sum: "$totalPrice" } } }]),
    MarketPurchase.aggregate<{ total: number }>([{ $match: { date: { $gte: `${month}-01`, $lte: `${month}-31` } } }, { $group: { _id: null, total: { $sum: "$totalPrice" } } }]),
  ]);
  return { today: round2(dayAgg[0]?.total ?? 0), month: round2(monthAgg[0]?.total ?? 0) };
}

/** Counters for the admin dashboard cards. */
export async function adminStats() {
  const [{ floorsBeds, active, inactive }, rooms, activeResidents, market] = await Promise.all([
    bedCounts(),
    Room.countDocuments(),
    Resident.countDocuments({ active: true }),
    marketSums(),
  ]);
  const totalBeds = floorsBeds.reduce((s, f) => s + f.total, 0);
  const occupied = floorsBeds.reduce((s, f) => s + f.occupied, 0);
  return {
    floors: FLOOR_NUMBERS.length,
    rooms,
    beds: totalBeds,
    occupiedBeds: occupied,
    availableBeds: totalBeds - occupied,
    activeResidents,
    todayActiveMeals: active,
    todayInactiveMeals: inactive,
    todayMarketExpense: market.today,
    monthlyMarketExpense: market.month,
  };
}

/** Aggregated, anonymous figures for the public statistics page (no personal data). */
export async function publicStats(days = 14) {
  const to = today();
  const from = addDays(to, -(days - 1));
  const [{ floorsBeds, active, inactive }, trend, ratings, purchases] = await Promise.all([
    bedCounts(),
    MealHistory.aggregate<{ _id: string; meals: number }>([
      { $match: { date: { $gte: from, $lte: to } } },
      { $group: { _id: "$date", meals: { $sum: { $add: [{ $cond: ["$breakfast", 1, 0] }, { $cond: ["$lunch", 1, 0] }, { $cond: ["$dinner", 1, 0] }] } } } },
    ]),
    FoodRating.aggregate<{ _id: string; average: number; count: number }>([
      { $match: { date: { $gte: addDays(to, -29), $lte: to } } },
      { $group: { _id: "$mealType", average: { $avg: "$stars" }, count: { $sum: 1 } } },
    ]),
    MarketPurchase.aggregate<{ _id: string; total: number }>([
      { $match: { date: { $gte: from, $lte: to } } },
      { $group: { _id: "$date", total: { $sum: "$totalPrice" } } },
    ]),
  ]);

  const trendMap = new Map(trend.map((t) => [t._id, t.meals]));
  const marketMap = new Map(purchases.map((p) => [p._id, round2(p.total)]));
  const ratingMap = new Map(ratings.map((r) => [r._id, r]));

  return {
    occupancyByFloor: floorsBeds.map((f) => ({ floor: f._id, totalBeds: f.total, occupiedBeds: f.occupied })),
    today: { mealsOn: active, mealsOff: inactive },
    mealTrend: eachDay(from, to).map((date) => ({ date, meals: trendMap.get(date) ?? 0 })),
    ratingsByMeal: MEAL_TYPES.map((mealType) => ({
      mealType,
      average: round2(ratingMap.get(mealType)?.average ?? 0),
      count: ratingMap.get(mealType)?.count ?? 0,
    })),
    marketDaily: eachDay(from, to).map((date) => ({ date, total: marketMap.get(date) ?? 0 })),
  };
}

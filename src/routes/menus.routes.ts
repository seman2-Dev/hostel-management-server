import { Router } from "express";
import { Types } from "mongoose";
import { authOf, requireAdmin } from "../middleware/auth";
import { DailyMenu } from "../models";
import { logActivity } from "../services/activity.service";
import { today } from "../services/meal.service";
import { notifyActiveResidents } from "../services/notify.service";
import { ApiError, asyncHandler } from "../utils/http";
import { idParam } from "../validation/common";
import { menuBody, menuListQuery, publishBody } from "../validation/schemas";

export const menusRouter = Router();
const OBJECT_ID = /^[a-fA-F0-9]{24}$/;

/** The published menu for today (hostel time), or null. Future/scheduled menus stay hidden until their day. */
menusRouter.get(
  "/today",
  asyncHandler(async (_req, res) => {
    res.json(await DailyMenu.findOne({ date: today(), published: true }));
  }),
);

menusRouter.get(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const q = menuListQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
    res.json(await DailyMenu.find(filter).sort({ date: -1 }).limit(400));
  }),
);

type MenuInput = ReturnType<typeof menuBody.parse>;

const toItems = (input: MenuInput["items"]) =>
  input.map((i) => ({
    _id: i.id && Types.ObjectId.isValid(i.id) && OBJECT_ID.test(i.id) ? new Types.ObjectId(i.id) : new Types.ObjectId(),
    mealType: i.mealType,
    nameEn: i.nameEn,
    nameBn: i.nameBn,
    descriptionEn: i.descriptionEn,
    descriptionBn: i.descriptionBn,
    image: i.image,
    special: i.special,
  }));

const announcePublished = (date: string) =>
  notifyActiveResidents({ type: "MENU", titleEn: `The menu for ${date} has been published`, titleBn: `${date} তারিখের মেনু প্রকাশ করা হয়েছে` });

async function create(req: Parameters<typeof authOf>[0], body: MenuInput) {
  const menu = await DailyMenu.create({ date: body.date, published: body.published, items: toItems(body.items) });
  await logActivity(authOf(req), "menuSaved", "—", body.date);
  if (menu.published) await announcePublished(menu.date);
  return menu;
}

menusRouter.post(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    res.status(201).json(await create(req, menuBody.parse(req.body)));
  }),
);

/** Upsert used by the frontend's `saveMenu`: real ObjectId → update; any other id → create. */
menusRouter.put(
  "/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = menuBody.parse(req.body);
    const id = String(req.params.id);
    if (!OBJECT_ID.test(id)) return void res.status(201).json(await create(req, body));

    const menu = await DailyMenu.findById(id);
    if (!menu) throw ApiError.notFound("MENU_NOT_FOUND");
    const previousDate = menu.date;
    const wasPublished = menu.published;
    menu.date = body.date;
    menu.published = body.published;
    menu.set("items", toItems(body.items));
    await menu.save(); // a duplicate date is rejected by the unique index → MENU_EXISTS
    await logActivity(authOf(req), "menuSaved", previousDate, body.date);
    if (!wasPublished && menu.published) await announcePublished(menu.date);
    res.json(menu);
  }),
);

menusRouter.delete(
  "/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const menu = await DailyMenu.findByIdAndDelete(id);
    if (!menu) throw ApiError.notFound("MENU_NOT_FOUND");
    await logActivity(authOf(req), "menuDeleted", menu.date, "Removed");
    res.status(204).end();
  }),
);

menusRouter.patch(
  "/:id/publish",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { published } = publishBody.parse(req.body);
    const menu = await DailyMenu.findById(id);
    if (!menu) throw ApiError.notFound("MENU_NOT_FOUND");
    const was = menu.published;
    menu.published = published;
    await menu.save();
    if (was !== published) {
      await logActivity(authOf(req), "menuPublish", was ? "Published" : "Draft", published ? "Published" : "Draft");
      if (published) await announcePublished(menu.date);
    }
    res.json(menu);
  }),
);

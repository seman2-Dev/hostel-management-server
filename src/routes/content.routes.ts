import { ADMIN_ROLES } from "../config/constants";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import { authOf, optionalAuth, requireAdmin } from "../middleware/auth";
import { Announcement, MarketItem, MarketPurchase } from "../models";
import { uploadRoot } from "../middleware/upload";
import { logActivity } from "../services/activity.service";
import { today } from "../services/meal.service";
import { notifyActiveResidents } from "../services/notify.service";
import { purchaseTotal, round2 } from "../utils/billing";
import { ApiError, asyncHandler } from "../utils/http";
import { idParam } from "../validation/common";
import {
  announcementBody,
  announcementListQuery,
  marketItemBody,
  marketSummaryQuery,
  purchaseBody,
  purchaseListQuery,
} from "../validation/schemas";

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;

/* ------------------------------ announcements --------------------------- */

export const announcementsRouter = Router();

announcementsRouter.get(
  "/",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { all } = announcementListQuery.parse(req.query);
    if (all === "true") {
      if (!req.auth || !ADMIN_ROLES.includes(req.auth.role)) throw ApiError.forbidden();
      res.json(await Announcement.find().sort({ startsAt: -1 }).limit(500));
      return;
    }
    const now = new Date();
    res.json(
      await Announcement.find({
        active: true,
        startsAt: { $lte: now },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      }).sort({ priority: -1, startsAt: -1 }),
    );
  }),
);

type AnnouncementInput = ReturnType<typeof announcementBody.parse>;

const announcementFields = (b: AnnouncementInput) => ({
  titleEn: b.titleEn,
  titleBn: b.titleBn,
  style: b.style,
  priority: b.priority,
  startsAt: new Date(b.startsAt),
  expiresAt: b.expiresAt ? new Date(b.expiresAt) : null,
  scrolling: b.scrolling,
  active: b.active,
});

async function createAnnouncement(req: Parameters<typeof authOf>[0], b: AnnouncementInput) {
  const doc = await Announcement.create(announcementFields(b));
  await logActivity(authOf(req), "announcementSaved", "—", b.titleEn);
  if (doc.active && doc.startsAt.getTime() <= Date.now()) {
    await notifyActiveResidents({ type: "ANNOUNCEMENT", titleEn: doc.titleEn, titleBn: doc.titleBn });
  }
  return doc;
}

announcementsRouter.post(
  "/",
  requireAdmin,
  asyncHandler(async (req, res) => {
    res.status(201).json(await createAnnouncement(req, announcementBody.parse(req.body)));
  }),
);

announcementsRouter.put(
  "/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = announcementBody.parse(req.body);
    const id = String(req.params.id);
    if (!OBJECT_ID.test(id)) return void res.status(201).json(await createAnnouncement(req, body));
    const existing = await Announcement.findById(id);
    if (!existing) throw ApiError.notFound();
    const previous = existing.titleEn;
    existing.set(announcementFields(body));
    await existing.save();
    await logActivity(authOf(req), "announcementSaved", previous, body.titleEn);
    res.json(existing);
  }),
);

announcementsRouter.delete(
  "/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const doc = await Announcement.findByIdAndDelete(id);
    if (!doc) throw ApiError.notFound();
    await logActivity(authOf(req), "announcementDeleted", doc.titleEn, "Removed");
    res.status(204).end();
  }),
);

/* --------------------------------- market -------------------------------- */

export const marketRouter = Router();

marketRouter.get(
  "/items",
  asyncHandler(async (_req, res) => {
    res.json(await MarketItem.find().sort({ category: 1, nameEn: 1 }));
  }),
);

type ItemInput = ReturnType<typeof marketItemBody.parse>;
const itemFields = (b: ItemInput) => ({
  nameEn: b.nameEn,
  nameBn: b.nameBn,
  category: b.category,
  defaultUnit: b.defaultUnit,
  defaultUnitPrice: b.defaultUnitPrice,
  isDefault: b.isDefault,
});

marketRouter.post(
  "/items",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = marketItemBody.parse(req.body);
    const doc = await MarketItem.create(itemFields(body));
    await logActivity(authOf(req), "defaultItemSaved", "—", body.nameEn);
    res.status(201).json(doc);
  }),
);

marketRouter.put(
  "/items/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = marketItemBody.parse(req.body);
    const id = String(req.params.id);
    if (!OBJECT_ID.test(id)) {
      const doc = await MarketItem.create(itemFields(body));
      await logActivity(authOf(req), "defaultItemSaved", "—", body.nameEn);
      return void res.status(201).json(doc);
    }
    const existing = await MarketItem.findById(id);
    if (!existing) throw ApiError.notFound();
    const previous = existing.nameEn;
    existing.set(itemFields(body));
    await existing.save();
    await logActivity(authOf(req), "defaultItemSaved", previous, body.nameEn);
    res.json(existing);
  }),
);

marketRouter.delete(
  "/items/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const doc = await MarketItem.findByIdAndDelete(id);
    if (!doc) throw ApiError.notFound();
    await logActivity(authOf(req), "defaultItemDeleted", doc.nameEn, "Removed");
    res.status(204).end();
  }),
);

marketRouter.get(
  "/purchases",
  asyncHandler(async (req, res) => {
    const q = purchaseListQuery.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
    if (q.category) filter.category = q.category;
    res.json(await MarketPurchase.find(filter).sort({ date: -1, createdAt: -1 }).limit(2000));
  }),
);

/** Today's (or a given day's) total, item count and the month-to-date total. */
marketRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const { date = today() } = marketSummaryQuery.parse(req.query);
    const month = date.slice(0, 7);
    const [day, monthly] = await Promise.all([
      MarketPurchase.aggregate<{ total: number; items: number }>([{ $match: { date } }, { $group: { _id: null, total: { $sum: "$totalPrice" }, items: { $sum: 1 } } }]),
      MarketPurchase.aggregate<{ total: number }>([{ $match: { date: { $gte: `${month}-01`, $lte: `${month}-31` } } }, { $group: { _id: null, total: { $sum: "$totalPrice" } } }]),
    ]);
    res.json({ date, total: round2(day[0]?.total ?? 0), itemCount: day[0]?.items ?? 0, monthTotal: round2(monthly[0]?.total ?? 0) });
  }),
);

type PurchaseInput = ReturnType<typeof purchaseBody.parse>;

async function purchaseFields(b: PurchaseInput) {
  if (b.receiptImage) {
    // Only files this API stored itself may be referenced.
    const file = path.join(uploadRoot, "receipts", path.basename(b.receiptImage));
    await stat(file).catch(() => {
      throw ApiError.badRequest("VALIDATION_ERROR", [{ field: "receiptImage", message: "unknown receipt file" }]);
    });
  }
  return {
    itemId: b.itemId,
    nameEn: b.nameEn,
    nameBn: b.nameBn,
    category: b.category,
    quantity: b.quantity,
    unit: b.unit,
    unitPrice: b.unitPrice,
    totalPrice: purchaseTotal(b.quantity, b.unitPrice), // quantity × unit price, computed on the server
    date: b.date,
    description: b.description,
    receiptImage: b.receiptImage,
  };
}

async function createPurchase(req: Parameters<typeof authOf>[0], b: PurchaseInput) {
  const doc = await MarketPurchase.create(await purchaseFields(b));
  await logActivity(authOf(req), "purchaseSaved", "—", `৳${doc.totalPrice}`, { name: doc.nameEn });
  return doc;
}

marketRouter.post(
  "/purchases",
  requireAdmin,
  asyncHandler(async (req, res) => {
    res.status(201).json(await createPurchase(req, purchaseBody.parse(req.body)));
  }),
);

marketRouter.put(
  "/purchases/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = purchaseBody.parse(req.body);
    const id = String(req.params.id);
    if (!OBJECT_ID.test(id)) return void res.status(201).json(await createPurchase(req, body));
    const existing = await MarketPurchase.findById(id);
    if (!existing) throw ApiError.notFound();
    const previousTotal = existing.totalPrice;
    existing.set(await purchaseFields(body));
    await existing.save();
    await logActivity(authOf(req), "purchaseEdited", `৳${previousTotal}`, `৳${existing.totalPrice}`, { name: existing.nameEn });
    res.json(existing);
  }),
);

marketRouter.delete(
  "/purchases/:id",
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const doc = await MarketPurchase.findByIdAndDelete(id);
    if (!doc) throw ApiError.notFound();
    await logActivity(authOf(req), "purchaseDeleted", `৳${doc.totalPrice}`, "Removed", { name: doc.nameEn });
    res.status(204).end();
  }),
);

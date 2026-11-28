import { Schema, model, type Types } from "mongoose";
import {
  ACTIVITY_ACTIONS,
  ANNOUNCEMENT_STYLES,
  BILLING_FORMULAS,
  MARKET_CATEGORIES,
  MARKET_UNITS,
  MEAL_TYPES,
  NOTIFICATION_TYPES,
  type ActivityAction,
  type MealType,
} from "../config/constants";
import { jsonPlugin } from "./plugins";

/* --------------------------------- Menu -------------------------------- */

export interface IMenuItem {
  _id: Types.ObjectId;
  mealType: MealType;
  nameEn: string;
  nameBn: string;
  descriptionEn: string;
  descriptionBn: string;
  image: string;
  special: boolean;
}

/** "" (use built-in art), "art:<key>" or a file this API stored under /uploads/food/. */
export const FOOD_IMAGE_REGEX = /^(|art:[a-z0-9-]{1,40}|\/uploads\/food\/[A-Za-z0-9._-]{1,100})$/;

const menuItemSchema = new Schema<IMenuItem>({
  mealType: { type: String, enum: MEAL_TYPES, required: true },
  nameEn: { type: String, required: true, trim: true, maxlength: 120 },
  nameBn: { type: String, required: true, trim: true, maxlength: 120 },
  descriptionEn: { type: String, trim: true, maxlength: 400, default: "" },
  descriptionBn: { type: String, trim: true, maxlength: 400, default: "" },
  image: { type: String, default: "", match: FOOD_IMAGE_REGEX },
  special: { type: Boolean, default: false },
});
jsonPlugin(menuItemSchema);

export interface IDailyMenu {
  date: string;
  published: boolean;
  items: Types.DocumentArray<IMenuItem>;
}

const menuSchema = new Schema<IDailyMenu>(
  {
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    published: { type: Boolean, default: false },
    items: { type: [menuItemSchema], default: [], validate: [(v: unknown[]) => v.length <= 40, "too many items"] },
  },
  { timestamps: true },
);
menuSchema.index({ date: 1 }, { unique: true });
jsonPlugin(menuSchema, ["createdAt", "updatedAt"]);
export const DailyMenu = model<IDailyMenu>("DailyMenu", menuSchema);

/* -------------------------------- Rating ------------------------------- */

export interface IFoodRating {
  residentId: Types.ObjectId;
  residentName: string;
  date: string;
  mealType: MealType;
  stars: number;
  feedback: string;
}

const ratingSchema = new Schema<IFoodRating>(
  {
    residentId: { type: Schema.Types.ObjectId, ref: "Resident", required: true },
    residentName: { type: String, required: true, maxlength: 120 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    mealType: { type: String, enum: MEAL_TYPES, required: true },
    stars: { type: Number, required: true, min: 1, max: 5, validate: [Number.isInteger, "stars must be an integer"] },
    feedback: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// A resident can rate a given meal only once – enforced by the database, not just the API.
ratingSchema.index({ residentId: 1, date: 1, mealType: 1 }, { unique: true });
ratingSchema.index({ date: 1, mealType: 1 });
jsonPlugin(ratingSchema);
export const FoodRating = model<IFoodRating>("FoodRating", ratingSchema);

/* ----------------------------- Announcement ---------------------------- */

export interface IAnnouncement {
  titleEn: string;
  titleBn: string;
  style: (typeof ANNOUNCEMENT_STYLES)[number];
  priority: number;
  startsAt: Date;
  expiresAt: Date | null;
  scrolling: boolean;
  active: boolean;
}

const announcementSchema = new Schema<IAnnouncement>(
  {
    titleEn: { type: String, required: true, trim: true, maxlength: 240 },
    titleBn: { type: String, required: true, trim: true, maxlength: 240 },
    style: { type: String, enum: ANNOUNCEMENT_STYLES, default: "GENERAL" },
    priority: { type: Number, min: 1, max: 5, default: 3, validate: [Number.isInteger, "priority must be an integer"] },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, default: null },
    scrolling: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
announcementSchema.index({ active: 1, startsAt: 1, expiresAt: 1 });
jsonPlugin(announcementSchema, ["createdAt", "updatedAt"]);
export const Announcement = model<IAnnouncement>("Announcement", announcementSchema);

/* --------------------------------- Market ------------------------------ */

export interface IMarketItem {
  nameEn: string;
  nameBn: string;
  category: (typeof MARKET_CATEGORIES)[number];
  defaultUnit: (typeof MARKET_UNITS)[number];
  defaultUnitPrice: number;
  isDefault: boolean;
}

const marketItemSchema = new Schema<IMarketItem>(
  {
    nameEn: { type: String, required: true, trim: true, maxlength: 80 },
    nameBn: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, enum: MARKET_CATEGORIES, required: true },
    defaultUnit: { type: String, enum: MARKET_UNITS, required: true },
    defaultUnitPrice: { type: Number, required: true, min: 0, max: 1_000_000 },
    isDefault: { type: Boolean, default: true },
  },
  { timestamps: true },
);
marketItemSchema.index({ nameEn: 1 });
jsonPlugin(marketItemSchema, ["createdAt", "updatedAt"]);
export const MarketItem = model<IMarketItem>("MarketItem", marketItemSchema);

export const RECEIPT_REGEX = /^\/uploads\/receipts\/[A-Za-z0-9._-]{1,100}$/;

export interface IMarketPurchase {
  itemId: Types.ObjectId | null;
  nameEn: string;
  nameBn: string;
  category: (typeof MARKET_CATEGORIES)[number];
  quantity: number;
  unit: (typeof MARKET_UNITS)[number];
  unitPrice: number;
  totalPrice: number;
  date: string;
  description: string;
  receiptImage: string | null;
}

const purchaseSchema = new Schema<IMarketPurchase>(
  {
    itemId: { type: Schema.Types.ObjectId, ref: "MarketItem", default: null },
    nameEn: { type: String, required: true, trim: true, maxlength: 80 },
    nameBn: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, enum: MARKET_CATEGORIES, required: true },
    quantity: { type: Number, required: true, min: 0.001, max: 1_000_000 },
    unit: { type: String, enum: MARKET_UNITS, required: true },
    unitPrice: { type: Number, required: true, min: 0, max: 1_000_000 },
    totalPrice: { type: Number, required: true, min: 0 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    receiptImage: { type: String, default: null, match: RECEIPT_REGEX },
  },
  { timestamps: true },
);
purchaseSchema.index({ date: -1 });
purchaseSchema.index({ category: 1, date: -1 });
jsonPlugin(purchaseSchema, ["createdAt", "updatedAt"]);
export const MarketPurchase = model<IMarketPurchase>("MarketPurchase", purchaseSchema);

/* ----------------------------- Notification ---------------------------- */

export interface INotification {
  userId: Types.ObjectId;
  type: (typeof NOTIFICATION_TYPES)[number];
  titleEn: string;
  titleBn: string;
  read: boolean;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    titleEn: { type: String, required: true, maxlength: 240 },
    titleBn: { type: String, required: true, maxlength: 240 },
    read: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
notificationSchema.index({ userId: 1, createdAt: -1 });
// Notifications are transient: remove them after 90 days.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });
jsonPlugin(notificationSchema, ["userId"]);
export const Notification = model<INotification>("Notification", notificationSchema);

/* ------------------------------ ActivityLog ---------------------------- */

export interface IActivityLog {
  action: ActivityAction;
  params?: Record<string, string | number>;
  adminId: Types.ObjectId;
  adminName: string;
  previousValue: string;
  newValue: string;
}

const activitySchema = new Schema<IActivityLog>(
  {
    action: { type: String, enum: ACTIVITY_ACTIONS, required: true },
    params: { type: Schema.Types.Mixed },
    adminId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    adminName: { type: String, required: true, maxlength: 120 },
    previousValue: { type: String, default: "", maxlength: 300 },
    newValue: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
activitySchema.index({ createdAt: -1 });
activitySchema.index({ action: 1, createdAt: -1 });

// Append-only: audit entries can be created but never edited or removed through the application.
const BLOCKED = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "replaceOne",
  "findOneAndDelete",
  "deleteMany",
] as const;
for (const op of BLOCKED) {
  activitySchema.pre(op, function () {
    throw new Error("The activity log is append-only");
  });
}
activitySchema.pre("deleteOne", { document: true, query: true }, function () {
  throw new Error("The activity log is append-only");
});
activitySchema.pre("save", function (next) {
  if (!this.isNew) return next(new Error("The activity log is append-only"));
  next();
});
jsonPlugin(activitySchema, ["adminId"]);
export const ActivityLog = model<IActivityLog>("ActivityLog", activitySchema);

/* -------------------------------- Settings ----------------------------- */

export interface ISettings {
  key: "singleton";
  hostelNameEn: string;
  hostelNameBn: string;
  established: number;
  mealRate: number;
  billingFormula: (typeof BILLING_FORMULAS)[number];
  fixedMonthlyCharge: number;
  cancelDeadline: string;
  activateDeadline: string;
  autoResetDaily: boolean;
  defaultMealState: boolean;
  currency: "BDT";
  /** Internal: last day the daily rollover ran (claimed atomically so it never runs twice). */
  lastRolloverDate: string | null;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const settingsSchema = new Schema<ISettings>(
  {
    key: { type: String, enum: ["singleton"], default: "singleton", required: true },
    hostelNameEn: { type: String, required: true, trim: true, maxlength: 120 },
    hostelNameBn: { type: String, required: true, trim: true, maxlength: 120 },
    established: { type: Number, required: true, min: 1800, max: 2200 },
    mealRate: { type: Number, required: true, min: 0, max: 100_000 },
    billingFormula: { type: String, enum: BILLING_FORMULAS, required: true },
    fixedMonthlyCharge: { type: Number, required: true, min: 0, max: 1_000_000 },
    cancelDeadline: { type: String, required: true, match: HHMM },
    activateDeadline: { type: String, required: true, match: HHMM },
    autoResetDaily: { type: Boolean, required: true },
    defaultMealState: { type: Boolean, required: true },
    currency: { type: String, enum: ["BDT"], default: "BDT" },
    lastRolloverDate: { type: String, default: null },
  },
  { timestamps: true },
);
settingsSchema.index({ key: 1 }, { unique: true });
settingsSchema.set("toJSON", {
  versionKey: false,
  transform: (_d: unknown, r: unknown) => {
    const ret = r as Record<string, unknown>;
    for (const k of ["_id", "key", "lastRolloverDate", "createdAt", "updatedAt"]) delete ret[k];
    return ret;
  },
});
export const Settings = model<ISettings>("Settings", settingsSchema);

import { Schema, model, type Types } from "mongoose";
import { ALL_ROOM_NUMBERS, BED_ID_REGEX, BED_LABELS, FLOOR_NUMBERS, OFFICIAL_ROOM_NUMBERS, floorOfRoom, type BedLabel, type FloorNumber } from "../config/constants";
import { jsonPlugin } from "./plugins";

/* ------------------------------- Floor ------------------------------- */

export interface IFloor {
  number: FloorNumber;
  nameEn: string;
  nameBn: string;
}

const floorSchema = new Schema<IFloor>({
  number: { type: Number, required: true, enum: FLOOR_NUMBERS },
  nameEn: { type: String, required: true, maxlength: 60 },
  nameBn: { type: String, required: true, maxlength: 60 },
});
floorSchema.index({ number: 1 }, { unique: true });
jsonPlugin(floorSchema);
export const Floor = model<IFloor>("Floor", floorSchema);

/* ------------------------------- Room -------------------------------- */

export interface IRoom {
  number: number;
  floor: FloorNumber;
  /** 0 = westernmost … 9 = easternmost on that floor. */
  position: number;
}

const roomSchema = new Schema<IRoom>({
  number: { type: Number, required: true, enum: ALL_ROOM_NUMBERS },
  floor: { type: Number, required: true, enum: FLOOR_NUMBERS },
  position: { type: Number, required: true, min: 0, max: 9 },
});
roomSchema.index({ number: 1 }, { unique: true });
roomSchema.index({ floor: 1, position: 1 }, { unique: true });

// The official numbering can never drift: floor and west→east position must match the fixed table.
roomSchema.pre("validate", function (next) {
  const expectedFloor = floorOfRoom(this.number);
  if (expectedFloor !== this.floor) return next(new Error(`Room ${this.number} belongs to floor ${expectedFloor ?? "?"}`));
  const expectedPosition = (OFFICIAL_ROOM_NUMBERS[this.floor] as readonly number[]).indexOf(this.number);
  if (expectedPosition !== this.position) return next(new Error(`Room ${this.number} must be at position ${expectedPosition}`));
  next();
});
jsonPlugin(roomSchema);
export const Room = model<IRoom>("Room", roomSchema);

/* -------------------------------- Bed -------------------------------- */

export interface IBed {
  _id: string; // "100-A"
  roomNumber: number;
  label: BedLabel;
  floor: FloorNumber;
  residentId: Types.ObjectId | null;
  /** Current meal status of this bed (the live "MealStatus"). Only meaningful while assigned. */
  mealOn: boolean;
}

const bedSchema = new Schema<IBed>(
  {
    _id: { type: String, required: true, match: BED_ID_REGEX },
    roomNumber: { type: Number, required: true, enum: ALL_ROOM_NUMBERS },
    label: { type: String, required: true, enum: BED_LABELS },
    floor: { type: Number, required: true, enum: FLOOR_NUMBERS },
    residentId: { type: Schema.Types.ObjectId, ref: "Resident", default: null },
    mealOn: { type: Boolean, default: false },
  },
  { versionKey: false },
);
// A room can only ever have beds A–D: (room,label) is unique and the label enum has four values.
bedSchema.index({ roomNumber: 1, label: 1 }, { unique: true });
// One resident can occupy at most one bed.
bedSchema.index({ residentId: 1 }, { unique: true, partialFilterExpression: { residentId: { $type: "objectId" } } });
bedSchema.index({ floor: 1 });

bedSchema.pre("validate", function (next) {
  if (this._id !== `${this.roomNumber}-${this.label}`) return next(new Error("Bed id must be <roomNumber>-<label>"));
  if (floorOfRoom(this.roomNumber) !== this.floor) return next(new Error("Bed floor does not match its room"));
  next();
});
jsonPlugin(bedSchema);
export const Bed = model<IBed>("Bed", bedSchema);

/* ------------------------------ Resident ----------------------------- */

export interface IResident {
  name: string;
  nameBn: string;
  email: string;
  phone: string;
  studentId: string;
  department: string;
  active: boolean;
  bedId: string | null;
  joinedAt: string; // YYYY-MM-DD
}

const residentSchema = new Schema<IResident>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nameBn: { type: String, trim: true, maxlength: 120, default: "" },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    studentId: { type: String, required: true, trim: true, maxlength: 30 },
    department: { type: String, trim: true, maxlength: 120, default: "" },
    active: { type: Boolean, default: true },
    bedId: { type: String, default: null, match: BED_ID_REGEX },
    joinedAt: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  },
  { timestamps: true },
);
residentSchema.index({ email: 1 }, { unique: true });
residentSchema.index({ studentId: 1 }, { unique: true });
residentSchema.index({ bedId: 1 }, { unique: true, partialFilterExpression: { bedId: { $type: "string" } } });
jsonPlugin(residentSchema, ["createdAt", "updatedAt"]);
export const Resident = model<IResident>("Resident", residentSchema);

/* ----------------------------- MealHistory --------------------------- */

export interface IMealHistory {
  residentId: Types.ObjectId;
  bedId: string;
  date: string; // YYYY-MM-DD in the hostel time zone
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
}

const mealHistorySchema = new Schema<IMealHistory>(
  {
    residentId: { type: Schema.Types.ObjectId, ref: "Resident", required: true },
    bedId: { type: String, required: true, match: BED_ID_REGEX },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    breakfast: { type: Boolean, default: false },
    lunch: { type: Boolean, default: false },
    dinner: { type: Boolean, default: false },
  },
  { versionKey: false },
);
// One record per resident per day.
mealHistorySchema.index({ residentId: 1, date: 1 }, { unique: true });
mealHistorySchema.index({ date: 1 });
jsonPlugin(mealHistorySchema);
export const MealHistory = model<IMealHistory>("MealHistory", mealHistorySchema);

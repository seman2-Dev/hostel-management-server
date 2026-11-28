import { Schema, model, type Types } from "mongoose";
import { ROLES, type Role } from "../config/constants";
import { jsonPlugin } from "./plugins";

export interface IUser {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  active: boolean;
  residentId: Types.ObjectId | null;
  mustChangePassword: boolean;
  failedLoginCount: number;
  lockUntil: Date | null;
  lastLoginAt: Date | null;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true, default: "RESIDENT" },
    active: { type: Boolean, default: true },
    residentId: { type: Schema.Types.ObjectId, ref: "Resident", default: null },
    mustChangePassword: { type: Boolean, default: false },
    failedLoginCount: { type: Number, default: 0, min: 0 },
    lockUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ residentId: 1 }, { unique: true, partialFilterExpression: { residentId: { $type: "objectId" } } });
jsonPlugin(userSchema, ["passwordHash", "failedLoginCount", "lockUntil"]);

export const User = model<IUser>("User", userSchema);

/** Refresh-token ledger: only a hash of the token id is stored, so a DB leak cannot mint sessions. */
export interface IRefreshToken {
  userId: Types.ObjectId;
  jtiHash: string;
  family: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent: string;
}

const refreshSchema = new Schema<IRefreshToken>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    jtiHash: { type: String, required: true },
    family: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    userAgent: { type: String, default: "", maxlength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

refreshSchema.index({ jtiHash: 1 }, { unique: true });
// Expired tokens are removed automatically by MongoDB.
refreshSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = model<IRefreshToken>("RefreshToken", refreshSchema);

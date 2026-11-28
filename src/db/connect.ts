import mongoose from "mongoose";
import { ALL_ROOM_NUMBERS } from "../config/constants";
import { env } from "../config/env";
import { Bed, Room } from "../models";
import { configureDns } from "../config/dns";

export async function connectDb(uri: string = env.MONGODB_URI): Promise<void> {
  configureDns();
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  // The unique constraints (rooms, beds, one-bed-per-resident, one-rating-per-meal…) are indexes,
  // so make sure they exist before the first request is served.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

/** Warns when the official structure (30 rooms / 120 beds) has not been seeded yet. */
export async function checkStructure(): Promise<{ rooms: number; beds: number; ok: boolean }> {
  const [rooms, beds] = await Promise.all([Room.countDocuments(), Bed.countDocuments()]);
  return { rooms, beds, ok: rooms === ALL_ROOM_NUMBERS.length && beds === ALL_ROOM_NUMBERS.length * 4 };
}

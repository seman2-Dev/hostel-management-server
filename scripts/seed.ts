/**
 * Idempotent seed: 3 floors, 30 rooms (explicit official numbering), 120 beds, settings, default market items.
 *   npm run seed          structure + settings + default items only (safe for production)
 *   npm run seed:demo     additionally creates demo accounts and sample residents (NEVER use in production)
 */
import { BED_LABELS, DEFAULT_MARKET_ITEMS, FLOOR_NAMES, FLOOR_NUMBERS, OFFICIAL_ROOM_NUMBERS, bedId } from "../src/config/constants";
import { env } from "../src/config/env";
import { connectDb, disconnectDb } from "../src/db/connect";
import { Bed, Floor, MarketItem, Resident, Room, Settings, User } from "../src/models";
import { today } from "../src/services/meal.service";
import { assignBed } from "../src/services/resident.service";
import { getSettings } from "../src/services/settings.service";
import { hashPassword } from "../src/utils/password";

export async function seedStructure(): Promise<void> {
  for (const f of FLOOR_NUMBERS) {
    const names = FLOOR_NAMES[f];
    await Floor.updateOne({ number: f }, { $setOnInsert: { number: f, nameEn: names.nameEn, nameBn: names.nameBn } }, { upsert: true });
    for (const [position, number] of OFFICIAL_ROOM_NUMBERS[f].entries()) {
      await Room.updateOne({ number }, { $setOnInsert: { number, floor: f, position } }, { upsert: true });
      for (const label of BED_LABELS) {
        await Bed.updateOne({ _id: bedId(number, label) }, { $setOnInsert: { _id: bedId(number, label), roomNumber: number, label, floor: f, residentId: null, mealOn: false } }, { upsert: true });
      }
    }
  }
  const settings = await getSettings();
  // Mark today as already rolled over so a fresh install does not reset meals on first start.
  await Settings.updateOne({ key: "singleton", lastRolloverDate: null }, { $set: { lastRolloverDate: today() } });
  for (const item of DEFAULT_MARKET_ITEMS) {
    await MarketItem.updateOne({ nameEn: item.nameEn, isDefault: true }, { $setOnInsert: { ...item, isDefault: true } }, { upsert: true });
  }
  void settings;
}

const DEMO_PASSWORD = "Demo@12345";

async function seedDemo(): Promise<void> {
  if (env.NODE_ENV === "production") throw new Error("Refusing to create demo accounts in production.");
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  await User.updateOne({ email: "admin@demo.hostel" }, { $setOnInsert: { name: "Demo Admin", email: "admin@demo.hostel", passwordHash, role: "ADMIN", active: true } }, { upsert: true });

  const people = [
    ["Rahim Uddin", "রহিম উদ্দিন", "resident@demo.hostel", "100-A"],
    ["Karim Hossain", "করিম হোসেন", "karim@demo.hostel", "100-B"],
    ["Sabbir Ahmed", "সাব্বির আহমেদ", "sabbir@demo.hostel", "201-A"],
    ["Tanvir Islam", "তানভীর ইসলাম", "tanvir@demo.hostel", "301-C"],
  ] as const;
  for (const [i, [name, nameBn, email, bed]] of people.entries()) {
    if (await Resident.exists({ email })) continue;
    const resident = await Resident.create({ name, nameBn, email, phone: `0171000000${i}`, studentId: `DEMO-${100 + i}`, department: "CSE", active: true, bedId: null, joinedAt: today() });
    await User.create({ name, email, passwordHash, role: "RESIDENT", active: true, residentId: resident._id });
    await assignBed(String(resident._id), bed);
    await Bed.updateOne({ _id: bed }, { $set: { mealOn: i % 3 !== 2 } });
  }
}

async function main(): Promise<void> {
  await connectDb();
  await seedStructure();
  if (process.argv.includes("--demo")) await seedDemo();
  const [rooms, beds] = await Promise.all([Room.countDocuments(), Bed.countDocuments()]);
  console.log(`Seed complete: ${rooms} rooms, ${beds} beds${process.argv.includes("--demo") ? " (+ demo data, password " + DEMO_PASSWORD + ")" : ""}.`);
  await disconnectDb();
}

if (require.main === module) {
  main().catch((e) => {
    console.error("Seed failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

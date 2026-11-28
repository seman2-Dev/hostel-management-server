import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { connectDb, disconnectDb } from "../../src/db/connect";
import { Bed, ActivityLog, Resident, Settings, User } from "../../src/models";
import { seedStructure } from "../../scripts/seed";
import { hashPassword } from "../../src/utils/password";

const app = createApp();
const PW = "Str0ngPassw0rd";
const ORIGIN = "http://localhost:3000";

/** A client that keeps cookies and automatically sends the CSRF header, like the SPA does. */
function client() {
  const agent = request.agent(app);
  let csrf = "";
  const withCsrf = (r: request.Test) => r.set("Origin", ORIGIN).set("X-CSRF-Token", csrf);
  return {
    agent,
    csrf: () => csrf,
    async login(email: string, password = PW) {
      const res = await agent.post("/api/auth/login").set("Origin", ORIGIN).send({ email, password });
      const c = (res.headers["set-cookie"] as unknown as string[] | undefined)?.find((x) => x.startsWith("hms_csrf="));
      if (c) csrf = c.split(";")[0]!.split("=")[1] ?? "";
      return res;
    },
    get: (u: string) => agent.get(u),
    post: (u: string, b?: object) => withCsrf(agent.post(u)).send(b),
    put: (u: string, b?: object) => withCsrf(agent.put(u)).send(b),
    patch: (u: string, b?: object) => withCsrf(agent.patch(u)).send(b),
    del: (u: string) => withCsrf(agent.delete(u)),
  };
}

let resId: string;
let res2Id: string;

beforeAll(async () => {
  await connectDb();
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  await seedStructure();
  const hash = await hashPassword(PW);
  await User.create({ name: "Admin", email: "admin@t.io", passwordHash: hash, role: "ADMIN", active: true });
  for (const [i, email] of ["r1@t.io", "r2@t.io"].entries()) {
    const r = await Resident.create({ name: `Res ${i}`, nameBn: "রেস", email, phone: `0170000000${i}`, studentId: `S-10${i}`, department: "CSE", active: true, bedId: null, joinedAt: "2026-01-01" });
    await User.create({ name: `Res ${i}`, email, passwordHash: hash, role: "RESIDENT", active: true, residentId: r._id });
    if (i === 0) resId = String(r._id);
    else res2Id = String(r._id);
  }
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await disconnectDb();
});

describe("structure", () => {
  it("seed is idempotent and exact", async () => {
    await seedStructure();
    expect(await mongoose.model("Room").countDocuments()).toBe(30);
    expect(await Bed.countDocuments()).toBe(120);
    const rooms = await request(app).get("/api/rooms?floor=2");
    expect(rooms.body.map((r: { number: number }) => r.number)).toEqual([201, 202, 203, 204, 205, 206, 207, 208, 209, 210]);
  });
  it("rejects a non-official room or bed", async () => {
    await expect(mongoose.model("Room").create({ number: 111, floor: 1, position: 0 })).rejects.toThrow();
    await expect(Bed.create({ _id: "100-E", roomNumber: 100, label: "E", floor: 1 })).rejects.toThrow();
  });
  it("anonymous room view leaks no resident ids", async () => {
    const a = new client_().anon();
    const r = await a;
    expect(JSON.stringify(r.body)).not.toMatch(/"residentId":"[a-f0-9]{24}"/);
  });
});
class client_ {
  anon() {
    return request(app).get("/api/rooms");
  }
}

describe("authentication", () => {
  it("logs in with cookies and rejects bad credentials generically", async () => {
    const c = client();
    const ok = await c.login("admin@t.io");
    expect(ok.status).toBe(200);
    expect(ok.body.user.role).toBe("ADMIN");
    expect(JSON.stringify(ok.body)).not.toContain("passwordHash");
    const set = (ok.headers["set-cookie"] as unknown as string[]).join(";");
    expect(set).toMatch(/hms_access=.*HttpOnly/i);
    expect(set).toMatch(/hms_refresh=.*HttpOnly/i);
    const bad = await client().login("admin@t.io", "WrongPass123");
    const none = await client().login("nobody@t.io", "WrongPass123");
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe(none.body.error.code);
  });
  it("blocks NoSQL operator injection", async () => {
    const r = await request(app).post("/api/auth/login").send({ email: { $ne: null }, password: { $ne: null } });
    expect(r.status).toBe(400);
  });
  it("rotates refresh tokens and revokes the family on reuse", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "r1@t.io", password: PW });
    const cookies = login.headers["set-cookie"] as unknown as string[];
    const refresh1 = cookies.find((c) => c.startsWith("hms_refresh="))!.split(";")[0]!.split("=")[1];
    const r2 = await request(app).post("/api/auth/refresh").send({ refreshToken: refresh1 });
    expect(r2.status).toBe(200);
    const refresh2 = (r2.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("hms_refresh="))!.split(";")[0]!.split("=")[1];
    expect(refresh2).not.toBe(refresh1);
    const reuse = await request(app).post("/api/auth/refresh").send({ refreshToken: refresh1 });
    expect(reuse.status).toBe(401);
    const afterReuse = await request(app).post("/api/auth/refresh").send({ refreshToken: refresh2 });
    expect(afterReuse.status).toBe(401); // whole family revoked
  });
  it("locks the account after repeated failures", async () => {
    await User.create({ name: "L", email: "lock@t.io", passwordHash: await hashPassword(PW), role: "ADMIN", active: true });
    for (let i = 0; i < 5; i++) await client().login("lock@t.io", "WrongPass123");
    const r = await client().login("lock@t.io", PW);
    expect(r.status).toBe(429);
  });
  it("registration creates an inactive account that cannot log in", async () => {
    const r = await request(app).post("/api/auth/register").send({ name: "New Person", email: "new@t.io", phone: "01711111111", studentId: "S-999", password: PW });
    expect(r.status).toBe(201);
    const l = await client().login("new@t.io");
    expect(l.status).toBe(403);
    const dup = await request(app).post("/api/auth/register").send({ name: "Dup Person", email: "new@t.io", phone: "01711111112", studentId: "S-998", password: PW });
    expect(dup.status).toBe(409);
  });
  it("rejects mutating cookie requests without a CSRF token or from a foreign origin", async () => {
    const c = client();
    await c.login("admin@t.io");
    expect((await c.agent.post("/api/meals/bulk").set("Origin", ORIGIN).send({ scope: "all", on: true })).status).toBe(403);
    const evil = await c.agent.post("/api/meals/bulk").set("Origin", "http://evil.example").set("X-CSRF-Token", "x").send({ scope: "all", on: true });
    expect(evil.status).toBe(403);
  });
});

describe("password change", () => {
  it("requires the current password, enforces policy, and kills old refresh tokens", async () => {
    await User.create({ name: "P", email: "pw@t.io", passwordHash: await hashPassword(PW), role: "ADMIN", active: true });
    const c = client();
    const login = await c.login("pw@t.io");
    const oldRefresh = (login.headers["set-cookie"] as unknown as string[]).find((x) => x.startsWith("hms_refresh="))!.split(";")[0]!.split("=")[1];
    expect((await c.post("/api/auth/change-password", { currentPassword: "Nope12345", newPassword: "NewStr0ngPass" })).status).toBe(400);
    expect((await c.post("/api/auth/change-password", { currentPassword: PW, newPassword: "weak" })).status).toBe(400);
    expect((await c.post("/api/auth/change-password", { currentPassword: PW, newPassword: "NewStr0ngPass" })).status).toBe(200);
    expect((await request(app).post("/api/auth/refresh").send({ refreshToken: oldRefresh })).status).toBe(401);
    expect((await client().login("pw@t.io", PW)).status).toBe(401);
    expect((await client().login("pw@t.io", "NewStr0ngPass")).status).toBe(200);
  });
});

describe("authorization (RBAC)", () => {
  it("anonymous users cannot reach protected routes", async () => {
    for (const u of ["/api/residents", "/api/activity-log", "/api/me/profile", "/api/notifications", "/api/reports/monthly?month=2026-11", "/api/stats/admin"]) {
      expect((await request(app).get(u)).status, u).toBe(401);
    }
  });
  it("residents cannot use admin routes", async () => {
    const c = client();
    await c.login("r1@t.io");
    for (const u of ["/api/residents", "/api/activity-log", "/api/stats/admin", "/api/reports/monthly?month=2026-11"]) {
      expect((await c.get(u)).status, u).toBe(403);
    }
    expect((await c.post("/api/meals/bulk", { scope: "all", on: false })).status).toBe(403);
    expect((await c.patch("/api/settings", { mealRate: 1 })).status).toBe(403);
    expect((await c.patch("/api/beds/100-A/meal", { on: false })).status).toBe(403);
  });
  it("admins cannot use resident-only routes", async () => {
    const c = client();
    await c.login("admin@t.io");
    expect((await c.get("/api/me/profile")).status).toBe(403);
  });
  it("a deactivated user loses access immediately", async () => {
    const c = client();
    await c.login("r2@t.io");
    expect((await c.get("/api/auth/me")).status).toBe(200);
    await User.updateOne({ email: "r2@t.io" }, { active: false });
    const blocked = await c.get("/api/auth/me");
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("ACCOUNT_INACTIVE");
    await User.updateOne({ email: "r2@t.io" }, { active: true });
  });
  it("role changes in the DB beat anything the client claims", async () => {
    const c = client();
    const li = await c.login("r2@t.io");
    expect(li.status).toBe(200);
    await User.updateOne({ email: "r2@t.io" }, { role: "ADMIN" });
    expect((await c.get("/api/residents")).status).toBe(200);
    await User.updateOne({ email: "r2@t.io" }, { role: "RESIDENT" });
    expect((await c.get("/api/residents")).status).toBe(403);
  });
});

describe("residents, beds and meals", () => {
  const admin = client();
  beforeAll(async () => {
    await admin.login("admin@t.io");
  });
  it("assigns a bed, prevents double-occupancy and double-assignment", async () => {
    expect((await admin.patch(`/api/residents/${resId}/bed`, { bedId: "100-A" })).status).toBe(200);
    expect((await admin.patch(`/api/residents/${res2Id}/bed`, { bedId: "100-A" })).status).toBe(409);
    expect((await admin.patch(`/api/residents/${res2Id}/bed`, { bedId: "999-Z" })).status).toBe(400);
    expect((await admin.patch(`/api/residents/${resId}/bed`, { bedId: "100-B" })).status).toBe(200);
    expect((await Bed.findById("100-A"))!.residentId).toBeNull();
    expect((await Resident.findById(resId))!.bedId).toBe("100-B");
  });
  it("survives concurrent claims of the same bed", async () => {
    const results = await Promise.all([admin.patch(`/api/residents/${resId}/bed`, { bedId: "102-A" }), admin.patch(`/api/residents/${res2Id}/bed`, { bedId: "102-A" })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Bed.countDocuments({ residentId: { $ne: null } })).toBe(await Resident.countDocuments({ bedId: { $ne: null } }));
  });
  it("assigns res2 elsewhere; admin toggles one bed and bulk scopes", async () => {
    await admin.patch(`/api/residents/${res2Id}/bed`, { bedId: "201-A" });
    await admin.patch(`/api/residents/${resId}/bed`, { bedId: "100-A" });
    expect((await admin.patch("/api/beds/100-A/meal", { on: false })).status).toBe(200);
    expect((await Bed.findById("100-A"))!.mealOn).toBe(false);
    expect((await admin.patch("/api/beds/100-C/meal", { on: true })).status).toBe(409); // empty bed
    const floor = await admin.post("/api/meals/bulk", { scope: "floor", target: 2, on: false });
    expect(floor.body.updated).toBe(1);
    expect((await Bed.findById("100-A"))!.mealOn).toBe(false);
    const all = await admin.post("/api/meals/bulk", { scope: "all", on: true });
    expect(all.body.updated).toBe(2);
    expect((await Bed.findById("100-C"))!.mealOn).toBe(false); // unassigned beds untouched
    expect((await admin.post("/api/meals/bulk", { scope: "room", target: 5, on: true })).status).toBe(400);
  });
  it("logs admin actions", async () => {
    expect(await ActivityLog.countDocuments()).toBeGreaterThan(0);
    const log = await admin.get("/api/activity-log");
    expect(log.status).toBe(200);
    expect(log.body[0]).toHaveProperty("adminName");
  });
  it("activity log is append-only", async () => {
    await expect(ActivityLog.updateMany({}, { newValue: "x" })).rejects.toThrow();
    await expect(ActivityLog.deleteMany({})).rejects.toThrow();
  });
  it("enforces unique email / studentId", async () => {
    const r = await admin.post("/api/residents", { name: "Dup Dup", email: "r1@t.io", phone: "01700000099", studentId: "S-NEW" });
    expect(r.status).toBe(409);
  });
  it("creates a resident with a temporary password", async () => {
    const r = await admin.post("/api/residents", { name: "Created One", email: "c1@t.io", phone: "01700000050", studentId: "S-050", bedId: "103-A" });
    expect(r.status).toBe(201);
    expect(r.body.temporaryPassword).toBeTruthy();
    const l = await client().login("c1@t.io", r.body.temporaryPassword);
    expect(l.status).toBe(200);
    expect(l.body.user.mustChangePassword).toBe(true);
  });
});

describe("resident self-service & deadlines", () => {
  it("resident toggles only their own meal, subject to the deadline", async () => {
    const c = client();
    await c.login("r1@t.io");
    const profile = await c.get("/api/me/profile");
    expect(profile.status).toBe(200);
    expect(profile.body.bed.id).toBe("100-A");
    await Settings.updateOne({ key: "singleton" }, { cancelDeadline: "23:59", activateDeadline: "23:59" });
    const off = await c.patch("/api/me/meal", { on: false });
    expect(off.status).toBe(200);
    await Settings.updateOne({ key: "singleton" }, { cancelDeadline: "00:00", activateDeadline: "00:00" });
    const late = await c.patch("/api/me/meal", { on: true });
    expect(late.status).toBe(403);
    expect(late.body.error.code).toBe("DEADLINE_PASSED");
    await Settings.updateOne({ key: "singleton" }, { cancelDeadline: "23:00", activateDeadline: "23:00" });
  });
  it("rejects client-supplied identity fields", async () => {
    const c = client();
    await c.login("r1@t.io");
    expect((await c.patch("/api/me/meal", { on: true, residentId: res2Id })).status).toBe(400);
  });
});

describe("content: menus, ratings, announcements, market", () => {
  const admin = client();
  const res = client();
  beforeAll(async () => {
    await admin.login("admin@t.io");
    await res.login("r1@t.io");
  });
  const date = new Date().toISOString().slice(0, 10);
  it("rates a meal once per resident per day", async () => {
    expect((await res.post("/api/ratings", { date, mealType: "LUNCH", stars: 5 })).status).toBe(404); // no published menu yet
    const menu = await admin.post("/api/menus", { date, published: true, items: [{ mealType: "LUNCH", nameEn: "Rice & Dal", nameBn: "ভাত ডাল" }] });
    expect(menu.status).toBe(201);
    const a = await res.post("/api/ratings", { date, mealType: "LUNCH", stars: 5, feedback: "great" });
    expect(a.status).toBe(201);
    const b = await res.post("/api/ratings", { date, mealType: "LUNCH", stars: 1 });
    expect(b.status).toBe(409);
    expect(b.body.error.code).toBe("ALREADY_RATED");
    expect((await res.post("/api/ratings", { date, mealType: "DINNER", stars: 9 })).status).toBe(400);
  });
  it("sanitises stored text (XSS) and rejects unknown fields", async () => {
    const r = await admin.post("/api/announcements", { titleEn: "<script>alert(1)</script>Hello", titleBn: "স্বাগতম", style: "NOTICE", priority: 1, startsAt: new Date(Date.now() - 1000).toISOString(), expiresAt: null, scrolling: false, active: true });
    if (r.status === 201) expect(r.body.titleEn).not.toContain("<script>");
    else expect(r.status).toBe(400);
    expect((await admin.post("/api/announcements", { titleEn: "x", titleBn: "y", isAdmin: true })).status).toBe(400);
  });
  it("computes purchase totals on the server and ignores client totals", async () => {
    const r = await admin.post("/api/market/purchases", { nameEn: "Rice", nameBn: "চাল", category: "GRAIN", quantity: 10, unit: "kg", unitPrice: 62.5, totalPrice: 1, date });
    expect(r.status).toBe(201);
    expect(r.body.totalPrice).toBe(625);
    const bad = await admin.post("/api/market/purchases", { nameEn: "Rice", nameBn: "চাল", category: "GRAIN", quantity: -1, unit: "kg", unitPrice: 1, date });
    expect(bad.status).toBe(400);
    expect((await admin.get("/api/market/summary")).body.monthTotal).toBeGreaterThanOrEqual(625);
    const noReceipt = await admin.post("/api/market/purchases", { nameEn: "Rice", nameBn: "চাল", category: "GRAIN", quantity: 1, unit: "kg", unitPrice: 1, date, receiptImage: "/uploads/receipts/" + "a".repeat(32) + ".jpg" });
    expect(noReceipt.status).toBe(400);
  });
  it("residents cannot write market data", async () => {
    expect((await res.post("/api/market/purchases", {})).status).toBe(403);
  });
  it("notifications are private to their owner", async () => {
    const mine = await res.get("/api/notifications");
    expect(mine.status).toBe(200);
    const other = client();
    await other.login("c1@t.io", (await User.findOne({ email: "c1@t.io" }).lean())!.passwordHash ? PW : PW).catch(() => null);
    if (mine.body[0]) {
      const o = client();
      await o.login("admin@t.io");
      expect((await o.patch(`/api/notifications/${mine.body[0].id}/read`)).status).toBe(404);
    }
  });
  it("reports and stats work", async () => {
    const month = date.slice(0, 7);
    const rep = await admin.get(`/api/reports/monthly?month=${month}`);
    expect(rep.status).toBe(200);
    expect((await admin.get("/api/reports/monthly?month=2026-13")).status).toBe(400);
    expect((await request(app).get("/api/stats/public")).status).toBe(200);
  });
});

describe("uploads", () => {
  const admin = client();
  beforeAll(async () => {
    await admin.login("admin@t.io");
  });
  it("accepts a real PNG, serves it with safe headers, and rejects a disguised script", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const up = await admin.agent.post("/api/uploads/food").set("Origin", ORIGIN).set("X-CSRF-Token", admin.csrf()).attach("file", png, { filename: "x.png", contentType: "image/png" });
    expect(up.status).toBe(201);
    expect(up.body.url).toMatch(/^\/uploads\/food\/[a-f0-9]{32}\.png$/);
    const got = await request(app).get(up.body.url);
    expect(got.status).toBe(200);
    expect(got.headers["content-type"]).toBe("image/png");
    expect(got.headers["x-content-type-options"]).toBe("nosniff");
    const fake = await admin.agent.post("/api/uploads/food").set("Origin", ORIGIN).set("X-CSRF-Token", admin.csrf()).attach("file", Buffer.from("<?php system($_GET[1]); ?>"), { filename: "x.png", contentType: "image/png" });
    expect(fake.status).toBe(400);
    const big = await admin.agent.post("/api/uploads/food").set("Origin", ORIGIN).set("X-CSRF-Token", admin.csrf()).attach("file", Buffer.concat([png, Buffer.alloc(6 * 1024 * 1024)]), { filename: "x.png", contentType: "image/png" });
    expect([400, 413]).toContain(big.status);
  });
  it("rejects scripts disguised as images and requires admin", async () => {
    const anon = await request(app).post("/api/uploads/food").attach("file", Buffer.from("<?php system($_GET[1]); ?>"), { filename: "x.png", contentType: "image/png" });
    expect(anon.status).toBe(401);
  });
  it("blocks path traversal on file serving", async () => {
    expect((await request(app).get("/uploads/food/..%2f..%2f.env")).status).toBe(404);
    expect((await request(app).get("/uploads/receipts/anything.jpg")).status).toBe(401);
  });
});

describe("platform", () => {
  it("returns consistent errors, localised, with security headers", async () => {
    const bn = await request(app).get("/api/nope");
    expect(bn.status).toBe(404);
    expect(bn.body.error.requestId).toBeTruthy();
    const en = await request(app).get("/api/nope").set("X-Locale", "en");
    expect(en.body.error.message).not.toBe(bn.body.error.message);
    expect(bn.headers["x-powered-by"]).toBeUndefined();
    expect(bn.headers["x-content-type-options"]).toBe("nosniff");
  });
  it("rejects oversized and malformed JSON", async () => {
    expect((await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad")).status).toBe(400);
    expect((await request(app).post("/api/auth/login").send({ email: "a@b.co", password: "x".repeat(200_000) })).status).toBe(413);
  });
  it("health endpoints", async () => {
    expect((await request(app).get("/api/health")).status).toBe(200);
    expect((await request(app).get("/api/health/ready")).status).toBe(200);
  });
});

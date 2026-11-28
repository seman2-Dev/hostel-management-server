import { Router } from "express";
import { env } from "../config/env";
import { CSRF_COOKIE, authOf, requireAuth } from "../middleware/auth";
import { loginLimiter, passwordLimiter, refreshLimiter, registerLimiter } from "../middleware/rateLimit";
import { User } from "../models";
import * as auth from "../services/auth.service";
import { notifyAdmins } from "../services/notify.service";
import { createResident } from "../services/resident.service";
import { ApiError, asyncHandler } from "../utils/http";
import { toPublicUser } from "../utils/serialize";
import { newCsrfToken } from "../utils/tokens";
import { changePasswordBody, loginBody, refreshBody, registerBody } from "../validation/schemas";

export const authRouter = Router();

/** Returns (and sets) the CSRF token the SPA must echo in the X-CSRF-Token header. */
authRouter.get("/csrf", (req, res) => {
  const existing = (req.cookies as Record<string, string> | undefined)?.[CSRF_COOKIE];
  const token = existing && /^[a-f0-9]{64}$/.test(existing) ? existing : newCsrfToken();
  res.cookie(CSRF_COOKIE, token, {
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    httpOnly: false,
    path: "/",
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 3600 * 1000,
  });
  res.json({ csrfToken: token });
});

authRouter.post(
  "/register",
  registerLimiter,
  asyncHandler(async (req, res) => {
    const body = registerBody.parse(req.body);
    const approved = env.REGISTRATION_AUTO_APPROVE;
    const { resident } = await createResident({
      name: body.name,
      nameBn: body.nameBn,
      email: body.email,
      phone: body.phone,
      studentId: body.studentId,
      department: body.department,
      password: body.password,
      active: approved,
    });
    const user = await User.findOne({ residentId: resident._id });
    if (!user) throw new ApiError(500, "INTERNAL_ERROR");
    if (!approved) {
      await notifyAdmins({ type: "ADMIN", titleEn: `New resident registration awaiting approval: ${body.name}`, titleBn: `নতুন আবাসিকের নিবন্ধন অনুমোদনের অপেক্ষায়: ${body.name}` });
    }
    // No session is opened here: the resident signs in (after approval, when approval is required).
    res.status(201).json({ user: toPublicUser(user), pendingApproval: !approved });
  }),
);

authRouter.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = loginBody.parse(req.body);
    res.json(await auth.login(req, res, email, password));
  }),
);

authRouter.post(
  "/refresh",
  refreshLimiter,
  asyncHandler(async (req, res) => {
    const body = refreshBody.parse(req.body);
    const token = auth.refreshTokenFrom(req, body?.refreshToken);
    res.json(await auth.rotateRefresh(req, res, token));
  }),
);

authRouter.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const body = refreshBody.parse(req.body);
    await auth.logout(auth.refreshTokenFrom(req, body?.refreshToken));
    auth.clearSessionCookies(res);
    res.status(204).end();
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await User.findById(authOf(req).id);
    if (!user) throw ApiError.unauthenticated();
    res.json({ user: toPublicUser(user) });
  }),
);

authRouter.post(
  "/change-password",
  passwordLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = changePasswordBody.parse(req.body);
    const me = authOf(req);
    await auth.changePassword(me.id, currentPassword, newPassword);
    const user = await User.findById(me.id);
    if (!user) throw ApiError.unauthenticated();
    res.json(await auth.issueSession(req, res, user)); // all old sessions were revoked → start a fresh one
  }),
);

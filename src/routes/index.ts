import { Router } from "express";
import { activityRouter, healthRouter, notificationsRouter, reportsRouter, settingsRouter, statsRouter } from "./admin.routes";
import { authRouter } from "./auth.routes";
import { announcementsRouter, marketRouter } from "./content.routes";
import { hostelRouter } from "./hostel.routes";
import { meRouter } from "./me.routes";
import { menusRouter } from "./menus.routes";
import { ratingsRouter } from "./ratings.routes";
import { residentsRouter } from "./residents.routes";
import { uploadsRouter } from "./uploads.routes";

/** Everything mounted under /api. */
export const apiRouter = Router();

apiRouter.use("/health", healthRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/residents", residentsRouter);
apiRouter.use("/menus", menusRouter);
apiRouter.use("/ratings", ratingsRouter);
apiRouter.use("/announcements", announcementsRouter);
apiRouter.use("/market", marketRouter);
apiRouter.use("/uploads", uploadsRouter);
apiRouter.use("/notifications", notificationsRouter);
apiRouter.use("/activity-log", activityRouter);
apiRouter.use("/settings", settingsRouter);
apiRouter.use("/reports", reportsRouter);
apiRouter.use("/stats", statsRouter);
// floors, rooms, beds and meals share one router (they all describe the physical hostel)
apiRouter.use("/", hostelRouter);

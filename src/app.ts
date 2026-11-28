import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import mongoSanitize from "express-mongo-sanitize";
import helmet from "helmet";
import { API_PREFIX, API_V1_PREFIX } from "./config/constants";
import { env } from "./config/env";
import { csrfProtect } from "./middleware/csrf";
import { requestContext } from "./middleware/context";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { globalLimiter } from "./middleware/rateLimit";
import { apiRouter } from "./routes";
import { filesRouter } from "./routes/uploads.routes";

export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  if (env.TRUST_PROXY > 0) app.set("trust proxy", env.TRUST_PROXY);

  app.use(requestContext);
  app.use(
    helmet({
      // This is a JSON API: nothing it returns should ever be rendered, framed or scripted.
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      // The SPA lives on another origin and loads uploaded food photos from here.
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.origins.includes(origin)),
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token", "X-Locale", "Accept-Language"],
      maxAge: 600,
    }),
  );
  app.use(globalLimiter);
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(mongoSanitize()); // strips $-operators and dotted keys from bodies/queries (NoSQL injection)

  app.use("/uploads", filesRouter);
  // Versioned API for new clients; the legacy prefix stays mounted so nothing breaks.
  app.use(API_PREFIX, csrfProtect, apiRouter);
  app.use(API_V1_PREFIX, csrfProtect, apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

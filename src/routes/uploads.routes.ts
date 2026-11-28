import path from "node:path";
import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { uploadLimiter } from "../middleware/rateLimit";
import { MIME_BY_EXT, SAFE_FILENAME, storeUpload, uploadMiddleware, uploadRoot, type UploadKind } from "../middleware/upload";
import { ApiError, asyncHandler } from "../utils/http";

/** Upload endpoints (admin only), mounted under /api/uploads. */
export const uploadsRouter = Router();

const upload = (kind: UploadKind) =>
  asyncHandler(async (req, res) => {
    const url = await storeUpload(kind, req.file);
    res.status(201).json({ url });
  });

uploadsRouter.post("/food", requireAdmin, uploadLimiter, uploadMiddleware.single("file"), upload("food"));
uploadsRouter.post("/receipt", requireAdmin, uploadLimiter, uploadMiddleware.single("file"), upload("receipts"));

/** Serves stored files at /uploads/... (mounted at the root, outside /api). */
export const filesRouter = Router();

function serve(kind: UploadKind) {
  return asyncHandler(async (req, res) => {
    const name = String(req.params.file);
    if (!SAFE_FILENAME.test(name)) throw ApiError.notFound(); // blocks traversal and anything we did not generate
    const mime = MIME_BY_EXT[path.extname(name)];
    if (!mime) throw ApiError.notFound();
    res.setHeader("Content-Type", mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", kind === "food" ? "public, max-age=86400" : "private, no-store");
    await new Promise<void>((resolve, reject) => {
      res.sendFile(name, { root: path.join(uploadRoot, kind), dotfiles: "deny" }, (err) => (err ? reject(ApiError.notFound()) : resolve()));
    });
  });
}

// Food photos are public; receipts require a signed-in user.
filesRouter.get("/food/:file", serve("food"));
filesRouter.get("/receipts/:file", requireAuth, serve("receipts"));

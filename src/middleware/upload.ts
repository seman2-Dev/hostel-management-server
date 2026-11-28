import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { env } from "../config/env";
import { ApiError } from "../utils/http";

export type UploadKind = "food" | "receipts";

export const uploadRoot = path.resolve(env.UPLOAD_DIR);

/** Memory storage keeps untrusted bytes off disk until the real file type has been verified. */
export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 0, parts: 2 },
});

interface Detected {
  ext: "jpg" | "png" | "webp" | "pdf";
  mime: string;
}

/** Detects the real type from the file signature – the client's filename and MIME type are ignored. */
export function detectFileType(buf: Buffer): Detected | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: "png", mime: "image/png" };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return { ext: "webp", mime: "image/webp" };
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-") return { ext: "pdf", mime: "application/pdf" };
  return null;
}

const ALLOWED: Record<UploadKind, ReadonlyArray<Detected["ext"]>> = {
  food: ["jpg", "png", "webp"],
  receipts: ["jpg", "png", "webp", "pdf"],
};

/** Validates and stores an uploaded file; returns the public URL path. SVG/HTML etc. are rejected. */
export async function storeUpload(kind: UploadKind, file: Express.Multer.File | undefined): Promise<string> {
  if (!file || file.size === 0) throw new ApiError(400, "UPLOAD_INVALID");
  const detected = detectFileType(file.buffer);
  if (!detected || !ALLOWED[kind].includes(detected.ext)) throw new ApiError(400, "UPLOAD_INVALID");

  const name = `${randomBytes(16).toString("hex")}.${detected.ext}`; // never derived from client input
  const dir = path.join(uploadRoot, kind);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), file.buffer, { flag: "wx", mode: 0o640 });
  return `/uploads/${kind}/${name}`;
}

export const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};
export const SAFE_FILENAME = /^[a-f0-9]{32}\.(jpg|png|webp|pdf)$/;

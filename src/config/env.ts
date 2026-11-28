import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });
import { z } from "zod";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1, "is required"),
  /** Comma-separated DNS servers for SRV lookups (mongodb+srv://), if Node's defaults refuse them. */
  DNS_SERVERS: z.string().optional(),

  JWT_ACCESS_SECRET: z.string().min(32, "must be at least 32 characters"),
  JWT_REFRESH_SECRET: z.string().min(32, "must be at least 32 characters"),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),

  /** Comma-separated list of allowed browser origins (CORS + CSRF origin check). */
  FRONTEND_ORIGIN: z.string().default("http://localhost:3000"),
  COOKIE_SECURE: bool.optional(),
  COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),
  COOKIE_DOMAIN: z.string().optional(),
  /** Number of reverse proxies in front of the app (for correct client IPs). */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),

  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_MB: z.coerce.number().min(0.1).max(25).default(5),

  HOSTEL_TIMEZONE: z.string().default("Asia/Dhaka"),
  DEFAULT_LOCALE: z.enum(["bn", "en"]).default("bn"),
  /** When false (default) newly registered residents stay inactive until an admin approves them. */
  REGISTRATION_AUTO_APPROVE: bool.default("false"),

  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  RATE_LIMIT_DISABLED: bool.default("false"),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().min(1).default(600),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_REGISTER_MAX: z.coerce.number().int().min(1).default(5),
  RATE_LIMIT_UPLOAD_MAX: z.coerce.number().int().min(1).default(40),

  LOG_REQUESTS: bool.default("true"),
  ENABLE_SCHEDULER: bool.default("true"),
});

export type Env = z.infer<typeof schema> & { COOKIE_SECURE: boolean; origins: string[] };

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Report variable names and reasons only – never the values (they may be secrets).
    const lines = result.error.issues.map((i) => ` - ${i.path.join(".") || "env"}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  const data = result.data;
  const isProd = data.NODE_ENV === "production";
  const secure = data.COOKIE_SECURE ?? isProd;

  const problems: string[] = [];
  if (data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET) problems.push("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ");
  if (isProd) {
    if (/change[-_ ]?me|example|secret-here/i.test(data.JWT_ACCESS_SECRET + data.JWT_REFRESH_SECRET)) {
      problems.push("JWT secrets still look like placeholders");
    }
    if (data.RATE_LIMIT_DISABLED) problems.push("RATE_LIMIT_DISABLED must not be true in production");
    if (!secure) problems.push("COOKIE_SECURE must be true in production");
  }
  if (data.COOKIE_SAMESITE === "none" && !secure) problems.push("COOKIE_SAMESITE=none requires COOKIE_SECURE=true");
  if (problems.length) throw new Error(`Invalid environment configuration:\n${problems.map((p) => ` - ${p}`).join("\n")}`);

  const origins = data.FRONTEND_ORIGIN.split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean);
  return { ...data, COOKIE_SECURE: secure, origins };
}

export const env: Env = parseEnv(process.env);

/**
 * Creates the first administrator.
 *   ADMIN_EMAIL=you@example.com ADMIN_NAME="Your Name" ADMIN_PASSWORD='…' npm run create-admin
 * If ADMIN_PASSWORD is not set the password is read from the terminal without echo.
 */
import readline from "node:readline";
import { connectDb, disconnectDb } from "../src/db/connect";
import { User } from "../src/models";
import { hashPassword, passwordSchema } from "../src/utils/password";

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void };
    out._writeToOutput = (s) => {
      if (s.includes(question)) process.stdout.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main(): Promise<void> {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const name = (process.env.ADMIN_NAME ?? "Administrator").trim();
  if (!email) throw new Error("Set ADMIN_EMAIL (and optionally ADMIN_NAME, ADMIN_PASSWORD).");
  const password = process.env.ADMIN_PASSWORD ?? (await promptHidden("Password: "));
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join("; "));

  await connectDb();
  if (await User.exists({ email })) throw new Error("A user with this email already exists.");
  await User.create({ name, email, passwordHash: await hashPassword(password), role: "ADMIN", active: true, mustChangePassword: false });
  console.log(`Admin ${email} created.`);
  await disconnectDb();
}

main().catch((e) => {
  console.error("create-admin failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});

/**
 * Secure initial Owner bootstrap — there is no public owner registration.
 *   OWNER_EMAIL=you@example.com OWNER_NAME="Owner" OWNER_PASSWORD='…' npm run create-owner
 * If OWNER_PASSWORD is unset the password is prompted for without echo.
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
  const email = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  const name = (process.env.OWNER_NAME ?? "Hostel Owner").trim();
  if (!email) throw new Error("Set OWNER_EMAIL (and optionally OWNER_NAME, OWNER_PASSWORD).");
  const password = process.env.OWNER_PASSWORD ?? (await promptHidden("Password: "));
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join("; "));

  await connectDb();
  if (await User.exists({ email })) throw new Error("A user with this email already exists.");
  await User.create({ name, email, passwordHash: await hashPassword(password), role: "OWNER", active: true, mustChangePassword: false });
  console.log(`Owner ${email} created.`);
  await disconnectDb();
}

main().catch((e) => {
  console.error("create-owner failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});

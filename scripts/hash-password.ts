import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { hashPassword } from "../lib/auth.ts";

/** Asks for a password without showing it, then prints the two login settings. */
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const silent = rl as unknown as { _writeToOutput: (s: string) => void };
rl.question("New password (at least 12 characters, not shown): ", (password) => {
  rl.close();
  console.log();
  if (password.length < 12) {
    console.error("Too short.");
    process.exitCode = 1;
    return;
  }
  console.log(`AUTH_PASSWORD_HASH=${hashPassword(password)}`);
  console.log(`SESSION_SECRET=${randomBytes(32).toString("base64url")}`);
});
silent._writeToOutput = () => undefined;

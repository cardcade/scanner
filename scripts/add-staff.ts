// bun run staff:add   (asks for the details; the password is not shown or stored in shell history)
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { getAuth } from "@/auth";

let hidden = false;
const output = new Writable({ write(chunk, _e, done) { if (!hidden) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const ask = async (label: string, secret = false) => {
  process.stdout.write(label);
  hidden = secret;
  const { value } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write("\n");
  return String(value ?? "").trim();
};
const name = await ask("Name: ");
const email = (await ask("Email: ")).toLowerCase();
const password = await ask("Password (12+ characters): ", true);
rl.close();
if (!name || !email.includes("@") || password.length < 12) {
  console.error("Need a name, an email, and a password of at least 12 characters.");
  process.exit(1);
}
const ctx = await getAuth().$context;
if (await ctx.internalAdapter.findUserByEmail(email)) {
  console.error("That email already has a login.");
  process.exit(1);
}
const user = await ctx.internalAdapter.createUser({ name, email, emailVerified: true }, { method: "email-password" });
await ctx.internalAdapter.linkAccount({
  userId: user.id, accountId: user.id, providerId: "credential", password: await ctx.password.hash(password),
});
console.log(`Added ${name}.`);
process.exit(0);

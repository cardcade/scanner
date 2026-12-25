import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/db";
import * as schema from "@/db/schema/auth";

/** The address staff open. Vercel provides its own; set BETTER_AUTH_URL to override it (e.g. for a custom domain). */
const address = () => process.env.BETTER_AUTH_URL
  ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);

const create = () => betterAuth({
  baseURL: address(),
  database: drizzleAdapter(getDb(), { provider: "pg", schema }),
  // Staff only: logins are made with `bun run staff:add`, never from the web.
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  // Counted in the database because online the app runs as several short-lived copies.
  rateLimit: { storage: "database" },
  plugins: [nextCookies()],
});
let instance: ReturnType<typeof create> | undefined;
/** Created on first use so `next build` works without a database. */
export const getAuth = () => (instance ??= create());

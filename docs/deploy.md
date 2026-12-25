# Putting the app online (Vercel + Neon)

1. **Neon:** use the **Singapore** region (same as `vercel.json`) and *pooled* connection strings, with separate databases:
   the test one in `.env`, the live one in `.env.vercel`. The second file needs `DATABASE_URL=` and `BETTER_AUTH_SECRET=`.
2. **Vercel:** `bunx vercel login`, then `bunx vercel link` (accept the suggestions).
3. **Settings:** `bun run vercel:env` copies `.env.vercel` to Vercel. The values are not shown on screen.
4. **Publish:** `bunx vercel deploy --prod`. This also creates or updates the tables in the live database.
5. **Logins:** `bun --env-file=.env.vercel scripts/add-staff.ts` for each person.
6. Open the address Vercel printed, sign in, and go to **Updates**: press **Update all cards**, then **Prepare scanner**
   and keep that page open until it finishes. Prices arrive by themselves.

To publish later changes, run step 4 again.

- **Address:** the app uses the project's own `vercel.app` address. For your own domain, add `BETTER_AUTH_URL` in Vercel's
  settings. Sign-in only works on that one address, so use the production one, not preview links.
- **Weekly job:** Mondays between 4 and 5 am Singapore time, new cards are added and prepared for scanning.
- **Free plan:** Vercel's terms limit it to personal or non-commercial use. See https://vercel.com/legal/terms.
- **Limits:** Vercel stops any request after 5 minutes. If a big update is cut off, press the button again; finished work is kept.

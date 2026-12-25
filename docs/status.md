# Where the project stands

Last updated 2026-12-25. Read this first when continuing on another computer.

## Done
- Magic card data, keyboard entry, batches, locations, stock list, camera scanner, Updates page.
- Live on Vercel (Singapore), deployed from `main` on GitHub, with Neon as the database.
- Branch `feat/prices`: daily prices through MTGJSON, and one Near Mint price for every condition. After merging to `main`,
  open **Updates** and press **Fetch prices now**. This is the first real test of whether Vercel can reach MTGJSON.

## To check
- `CRON_SECRET` must exist in Vercel's settings, or the weekly card update never runs.
- Scanner with a real phone and about 100 real cards, including foils and sleeves.
- Two people committing batches at the same time on Neon.
- Terms of Riot, Scryfall and Card Kingdom before a public website shows their data.

## Next, in order
1. **Stock and selling:** move, correct, sell or remove, history, individual records for special cards, and a manual price
   that replaces the market price for one card and condition.
2. **Pricing and website views:** price rules, read-only `storefront` views with their own database login that cannot see
   costs or staff.
3. **Riftbound:** detail tables and importer (`docs/adding-a-game.md`). Shared inventory code should not need changes.

## Decisions
- Use bun, not npm. Card data and stock live in Neon; the public browsing site is a separate project that reads Neon.
- Identical cards are counted; special cards get their own record.
- Prices are Card Kingdom's, today's only, no history. Every condition uses the Near Mint price; special prices are manual.
- Card Kingdom refuses requests from Vercel. Do not disguise the app to get around that.
- Stock changes only by adding rows to `stock_movement`; database triggers keep the totals.
- This app runs on port 3100 because the shop's POS uses 3000.
- `.env` decides which database local commands change. Keep DEV active except when deliberately working on the live one.

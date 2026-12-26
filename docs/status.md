# Where the project stands

Last updated 2026-12-26. Read this first when continuing on another computer.

## The three websites
- **This one, the scanner:** card inventory only. It takes cards in and says where they are. It never sells.
- **Website A, the web front:** customers browse stock and prices, fill a cart and submit an order.
- **Website B, the POS:** gets a notification for each order and processes it. Selling happens here.

## Done
- Magic card data, keyboard entry, batches, locations, stock list, camera scanner, Updates page.
- Live on Vercel (Singapore), deployed from `main` on GitHub, with Neon as the database.
- Branch `feat/prices`: daily prices through MTGJSON, and one Near Mint price for every condition. After merging to `main`,
  open **Updates** and press **Fetch prices now**. This is the first real test of whether Vercel can reach MTGJSON.

- Sorted boxes: the app places each card by rarity (box), color (column) and name. Staff mark a box full and the next one
  is created. Run `bun run db:migrate` (publishing does this by itself).
- Storage rules staff can change, for the shop and per consignor; consignment owners with their own storage; deleting batches.

## To check
- Confirm that Uncommon and Common cards are kept in separate boxes.
- `CRON_SECRET` must exist in Vercel's settings, or the weekly card update never runs.
- Scanner with a real phone and about 100 real cards, including foils and sleeves.
- Two people committing batches at the same time on Neon.
- Terms of Riot, Scryfall and Card Kingdom before a public website shows their data.

## Next, in order
1. **Stock:** move, correct or remove, history, individual records for special cards, and a manual price that replaces the
   market price for one card and condition. No selling.
2. **Pricing and website views:** price rules, read-only `storefront` views with their own database login that cannot see
   costs or staff. Used by website A.
3. **Orders (websites A and B, not here):** agree how the POS takes sold cards out of stock. The plan is one negative
   `stock_movement` row with reason `sale` per card and location. Still open: which `staff_id` the POS writes, its own
   database login, and how cards in a submitted order are kept from being ordered twice.
4. **Riftbound:** detail tables and importer (`docs/adding-a-game.md`). Shared inventory code should not need changes.

## Decisions
- Use bun, not npm. Card data and stock live in Neon; the public browsing site is a separate project that reads Neon.
- Look: an arcade cabinet in the colors of the shop's coin (`src/app/globals.css`), dark only. Orange is kept for the main
  action, the selected choice and where a card goes.
- Selling belongs to the POS. The `sale` reason stays in the stock log so the POS can use it; this app never writes it.
- A box has five columns, one per color. When color picks the column, multicolor, colorless and land cards get their own boxes.
- Changing a storage rule never moves cards that are in stock; it applies to new cards and open batches.
- `location.owner_id` says whose cards are there (null is the shop), so a sale's location tells the POS whom to pay.
- Batches are hidden, not erased, when deleted (`status = 'deleted'`). Their stock is reversed with `correction` rows.
- Staff do not choose locations. Cards from before sorted boxes stay where they were recorded.
- Identical cards are counted; special cards get their own record.
- Prices are Card Kingdom's sell price and buylist price, today's only, no history. Every condition uses the Near Mint price; special prices are manual.
- A buylist price missing from today's list is cleared, never kept: paying by an old one loses money.
- Card Kingdom refuses requests from Vercel. Do not disguise the app to get around that.
- Stock changes only by adding rows to `stock_movement`; database triggers keep the totals.
- This app runs on port 3100 because the shop's POS uses 3000.
- `.env` decides which database local commands change. Keep DEV active except when deliberately working on the live one.

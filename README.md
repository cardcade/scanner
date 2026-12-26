# Card inventory

Staff tool for entering trading cards into stock. Data lives in a Neon (Postgres) database.
Magic: The Gathering works today; other games plug in (see `docs/adding-a-game.md`).

**To run it online for phones, follow `docs/deploy.md`.** The steps below run it on one computer.

## First-time setup

1. Create a project at neon.tech and copy its connection string.
2. Copy `.env.example` to `.env` and fill in the three values. Keep this file private.
3. Install and create the tables: `bun install`, then `bun run db:migrate`
4. Load Magic cards: `bun run sync mtg` (a slow connection can take 20+ minutes; it is safe to rerun)
5. Prepare the camera scanner: `bun run scan:index mtg` (about 650 MB of small pictures, once; see `docs/scanner.md`)
6. Create a login for each staff member: `bun run staff:add`
7. Start it: `bun run build`, then `bun run start`, and open http://localhost:3100
   (use `bun run dev` instead while changing the code). Port 3100 avoids clashing with a POS on 3000.

To let other computers in the shop connect, set `BETTER_AUTH_URL` to the address they open; sign-in is refused from any other address.

To try it without Neon, run `bun run db:local` in one terminal and use the address it prints as `DATABASE_URL`.

## Entering cards

1. **Add cards:** start a batch for each pile, and say whose cards they are: the shop's or a consignor's.
2. Type `frc 21` or `sol ring`, use the arrow keys to choose, and press Enter.
3. Then: `F` finish, `N` `L` `M` `H` `D` condition, digits for quantity, Enter to add, Esc to go back.
   Finish and condition stay the same for the next card. For `★` in a number, type `*`.
4. **Sort into boxes** goes through the cards one by one, in shelf order, and shows the box and column for each. Press Enter
   for the next card. If a card no longer fits, press **Box full before this**.
5. **Put into stock** when the pile is done. Until then nothing counts as stock.

**Delete batch** hides a batch for good. If it was in stock, its cards are taken out again with corrections in the stock log.
That is refused once any of its cards have left stock.

## Where cards are kept

The app decides, using a rule you can change under **Locations**. The standard rule: rarity picks the box, color picks the
column, and cards are A-Z within a column, e.g. `Magic Rare & Mythic > Box 1 > Blue`. One batch therefore ends up in many places.

- **Changing the rule:** choose what to sort by first, second and third (rarity, color, set), whether cards are kept in boxes,
  binders or folders, and whether each value of the first has its own. Batches not in stock yet get new places. Cards in stock
  stay where they are, and new cards start new boxes, so two ways of sorting never mix in one box.
- **Rarities:** Rare & Mythic, Uncommon, and Common.
- **Colors:** White, Blue, Black, Red, Green, Multicolor, Colorless and Land. When color picks the column, the last three get
  separate boxes, because a box has five columns.
- **Full boxes:** staff say when a box is full; the app then creates the next number. **Locations** can also mark a box
  full, or as having room again.
- **Names:** **Rename** on the Locations page gives a box, binder or folder its own name, such as `Trade binder`. Clear the
  name to go back to `Folder 1`.

What counts as a rarity or color in Magic is in `src/games/mtg/shelf.ts`.

## Consignment

Add each owner under **Consignment**, then choose their name when starting a batch. Their cards are kept under their own name,
e.g. `Ana (consignment) > Magic > Folder 1 > Common, Red`, and never share a box, binder or folder with anyone else's.
The standard is one folder in the shop's sorting order; each owner's page can change that. **Stock** can show one owner's cards.
Consigned batches have no "total paid", because the shop does not buy the cards.

## Selling

Not here. Customers order on the web front, and the POS receives and processes the order. Those are separate projects.

## When a new set comes out

Open **Updates**, type the set codes and press **Add sets**, then **Prepare scanner**. Online, this also happens by
itself every week. Or from a terminal: run `bun run sync mtg --set hob,hoc` (the set codes, including Commander sets), then `bun run scan:index mtg`.
Only the new cards are added; stock and batches are untouched. A full `bun run sync` also picks up new sets.

## Prices

Magic prices come from Card Kingdom. Only today's are kept: each update replaces the last, and there is no history.
The app fetches them by itself when someone opens it and they are over 12 hours old. The page does not wait; new prices
show on the next page load once the download finishes. Every batch shows the date of its prices.

Every card shows two prices: **Sell**, what Card Kingdom sells it for, and **Buylist**, what it pays for one. No buylist price
means Card Kingdom is not buying that card now, or the daily source left it out. What you paid for a batch is split by sell price.

Every condition shows the Near Mint prices, damaged cards included.

Card Kingdom refuses requests from Vercel, so the daily prices come through [MTGJSON](https://mtgjson.com), which republishes
them every day. It leaves out a few percent; those cards keep their last sell price but lose their
buylist price, because an old one could make you overpay. To fill both in, run
`bun run prices mtg --full` on the shop's computer now and then. It asks Card Kingdom directly and updates whichever
database `DATABASE_URL` in `.env` points to.

## Commands

| Command | What it does |
|---|---|
| `bun run sync mtg --file <file>` | Load Magic from an already downloaded Scryfall `default_cards` file |
| `bun run prices` | Fetch today's prices now (normally automatic) |
| `bun run prices mtg --full` | Get Card Kingdom's own complete list (not from Vercel) |
| `bun run sync` | Refresh card data for every game. Run weekly, or when cards are missing |
| `bun run sync mtg --set <codes>` | Add or refresh just those sets |
| `bun run scan:index mtg` | Prepare new cards for the camera scanner |
| `bun run vercel:env` | Copy live settings from `.env.vercel` to Vercel |
| `bun run db:migrate` | Apply table changes |
| `bun run db:generate` | Create a migration after editing `src/db/schema` |
| `bun run test` | Run the tests (no database needed) |

## How it fits together

- `src/db/schema/catalog.ts`: cards and printings, shared by every game
- `src/db/schema/mtg.ts`: Magic-only details
- `src/db/schema/inventory.ts`: SKUs, locations, batches and stock, the same for every game
- `src/pricing/`: today's market prices
- `src/games/`: one folder per game
- `src/inventory/`: the only code here that changes stock; `rules.ts` and `boxes.ts` decide where cards go

Stock changes only by adding a row to `stock_movement`. The database then updates `stock_level` itself,
refuses to go below zero, and refuses to edit the log.


Times to force a commit: 1
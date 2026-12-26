# Adding a game

Stock, batches and search are shared, so they should not need changes. If they do, the shared design is wrong: fix it there.

1. **Tables:** add `src/db/schema/<game>.ts` with one table keyed by `card_id` (facts about the game piece) and one keyed
   by `printing_id` (facts about that version). Export it from `src/db/schema/index.ts`, then run `bun run db:generate`.
2. **Module:** add `src/games/<game>/index.ts` with a `GameModule`: finishes, languages, how collector numbers are typed,
   `sync`, `sortKeys` (what staff can sort by, standard order first) and `traits` (each card's value for those keys). Register it in `src/games/index.ts`.
3. **Sync:** fill the shared tables (`card_set`, `card`, `printing`, `printing_finish`, `external_id`)
   and your two tables. It must be safe to rerun and must never delete a printing; set `active = false`.
4. **Prices (optional):** give the module a `prices` source that returns one row per printing and finish, with a sell and a buy price. Replacing
   the old prices and refreshing them is shared.
5. Run `bun run db:migrate`, then `bun run sync <game>`.

**Finish or printing detail?** If one collector number is sold both ways, it is a finish. If it has its own number
(Magic surge foil, Riftbound signature), it is a printing detail.

**Riftbound:** use TCGCSV (category 89) as the main list, because Riftcodex was missing Radiance in December 2026.
Riftcodex adds domains, energy, might and power.
TCGCSV also has prices. Finishes there are Normal and Foil.

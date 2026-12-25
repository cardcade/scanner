import { and, asc, eq, gt, like } from "drizzle-orm";
import { getDb } from "@/db";
import { card, marketPrice, printing, sku, stockLevel } from "@/db/schema";
import { searchText } from "@/games/text";
import { listLocations } from "@/inventory/locations";
import { marketPrices } from "@/inventory/search";
import { priceFor, showPrice } from "@/pricing/price";
import { requireStaff } from "@/staff";

export default async function Stock({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  await requireStaff();
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  const db = getDb();
  const [rows, places] = await Promise.all([
    db.select({ code: sku.code, name: card.name, quantity: stockLevel.quantity, condition: sku.condition, prices: marketPrices, locationId: stockLevel.locationId })
      .from(stockLevel)
      .innerJoin(sku, eq(sku.id, stockLevel.skuId))
      .innerJoin(printing, eq(printing.id, sku.printingId))
      .innerJoin(card, eq(card.id, printing.cardId))
      .leftJoin(marketPrice, and(eq(marketPrice.printingId, sku.printingId), eq(marketPrice.finish, sku.finish)))
      .where(and(gt(stockLevel.quantity, 0), ...searchText(query).split(" ").filter(Boolean).map((w) => like(card.searchName, `%${w}%`))))
      .orderBy(asc(card.name), asc(sku.code), asc(stockLevel.locationId)).limit(200),
    listLocations(db),
  ]);
  const path = new Map(places.map((p) => [p.id, p.path]));
  return (
    <>
      <h1>Stock</h1>
      <form className="row"><label className="grow">Card name<input name="q" defaultValue={query} /></label><button>Search</button></form>
      {rows.length === 0 ? <p className="muted">{query ? "Nothing in stock matches." : "Nothing in stock yet."}</p> : (
        <table>
          <thead><tr><th>Card</th><th>SKU</th><th>Location</th><th className="num">Qty</th><th className="num">Market each</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={`${r.code}-${r.locationId}`}><td>{r.name}</td><td>{r.code}</td><td>{path.get(r.locationId)}</td><td className="num">{r.quantity}</td><td className="num">{showPrice(priceFor(r.prices, r.condition))}</td></tr>)}</tbody>
        </table>)}
      {rows.length === 200 && <p className="muted">Showing the first 200. Search by name to narrow it down.</p>}
    </>
  );
}

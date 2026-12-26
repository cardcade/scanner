import { and, asc, eq, gt, isNull, like } from "drizzle-orm";
import { getDb } from "@/db";
import { card, location, marketPrice, printing, sku, stockLevel } from "@/db/schema";
import { searchText } from "@/games/text";
import { listLocations } from "@/inventory/locations";
import { listOwners } from "@/inventory/owners";
import { showPrice } from "@/pricing/price";
import { requireStaff } from "@/staff";

export default async function Stock({ searchParams }: { searchParams: Promise<{ q?: string | string[]; owner?: string | string[] }> }) {
  await requireStaff();
  const { q, owner } = await searchParams;
  const query = typeof q === "string" ? q : "";
  const whose = typeof owner === "string" && /^(shop|[1-9]\d{0,8})$/.test(owner) ? owner : "";
  const db = getDb();
  const [rows, places, owners] = await Promise.all([
    db.select({ code: sku.code, name: card.name, quantity: stockLevel.quantity, condition: sku.condition, price: marketPrice.price, buyPrice: marketPrice.buyPrice, locationId: stockLevel.locationId })
      .from(stockLevel)
      .innerJoin(sku, eq(sku.id, stockLevel.skuId))
      .innerJoin(location, eq(location.id, stockLevel.locationId))
      .innerJoin(printing, eq(printing.id, sku.printingId))
      .innerJoin(card, eq(card.id, printing.cardId))
      .leftJoin(marketPrice, and(eq(marketPrice.printingId, sku.printingId), eq(marketPrice.finish, sku.finish)))
      .where(and(gt(stockLevel.quantity, 0), whose === "shop" ? isNull(location.ownerId) : whose ? eq(location.ownerId, Number(whose)) : undefined,
        ...searchText(query).split(" ").filter(Boolean).map((w) => like(card.searchName, `%${w}%`))))
      .orderBy(asc(card.name), asc(sku.code), asc(stockLevel.locationId)).limit(200),
    listLocations(db),
    listOwners(db),
  ]);
  const path = new Map(places.map((p) => [p.id, p.path]));
  return (
    <>
      <h1>Stock</h1>
      <form className="row"><label className="grow">Card name<input name="q" defaultValue={query} /></label>
        <label>Whose cards<select name="owner" defaultValue={whose} key={whose}><option value="">Everyone&apos;s</option><option value="shop">The shop&apos;s</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label><button>Search</button></form>
      {rows.length === 0 ? <p className="muted">{query || whose ? "Nothing in stock matches." : "Nothing in stock yet."}</p> : (
        <table>
          <thead><tr><th>Card</th><th>SKU</th><th>Location</th><th className="num">Qty</th><th className="num">Sell each</th><th className="num">Buylist each</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={`${r.code}-${r.locationId}`}><td>{r.name}</td><td>{r.code}</td><td className="where">{path.get(r.locationId)}</td><td className="num" data-label="Qty">{r.quantity}</td><td className="num" data-label="Sell">{showPrice(r.price)}</td><td className="num" data-label="Buylist">{showPrice(r.buyPrice)}</td></tr>)}</tbody>
        </table>)}
      {rows.length === 200 && <p className="muted">Showing the first 200. Search by name to narrow it down.</p>}
    </>
  );
}

import Link from "next/link";
import { getDb } from "@/db";
import { listOwners } from "@/inventory/owners";
import { requireStaff } from "@/staff";
import { saveOwner } from "../actions";
import { OwnerName } from "./owner-name";

export default async function Consignment() {
  await requireStaff();
  const owners = await listOwners(getDb());
  return (
    <>
      <h1>Consignment</h1>
      <p className="muted">People whose cards you keep and sell for them. Each person has their own boxes, binders or folders, never
        shared with the shop or anyone else. To take in their cards, choose their name when you start a batch.</p>
      <OwnerName action={saveOwner.bind(null, null)} name="" button="Add person" />
      {owners.length === 0 ? <p className="muted">Nobody yet.</p> : (
        <table>
          <thead><tr><th className="num">Cards in stock</th><th>Owner</th><th className="num">Sell value</th><th className="num">Buylist value</th><th /></tr></thead>
          <tbody>{owners.map((o) => (
            <tr key={o.id}>
              <td className="num" data-label="Cards">{o.cards}</td><td><Link href={`/consignment/${o.id}`}>{o.name}</Link></td>
              <td className="num" data-label="Sell">${o.value.toFixed(2)}</td><td className="num" data-label="Buylist">${o.buyValue.toFixed(2)}</td><td><Link href={`/stock?owner=${o.id}`}>See cards</Link></td>
            </tr>))}</tbody>
        </table>)}
    </>
  );
}

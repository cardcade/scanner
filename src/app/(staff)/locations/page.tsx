import { eq, sql } from "drizzle-orm";
import Link from "next/link";
import { getDb } from "@/db";
import { intakeBatch, intakeLine, stockLevel } from "@/db/schema";
import { games } from "@/games";
import { listLocations } from "@/inventory/locations";
import { requireStaff } from "@/staff";
import { getRule } from "@/inventory/rules";
import { setBoxFull } from "../actions";
import { RuleForm } from "../rule-form";
import { RenameBox } from "./rename";

export default async function Locations() {
  await requireStaff();
  const db = getDb();
  const [all, counts, drafts] = await Promise.all([
    listLocations(db),
    db.select({ id: stockLevel.locationId, n: sql<number>`sum(${stockLevel.quantity})::int` }).from(stockLevel).groupBy(stockLevel.locationId),
    db.selectDistinct({ id: intakeLine.locationId }).from(intakeLine).innerJoin(intakeBatch, eq(intakeBatch.id, intakeLine.batchId)).where(eq(intakeBatch.status, "draft")),
  ]);
  const rules = await Promise.all(Object.values(games).map(async (game) => ({ game, rule: await getRule(db, game.id, null) })));
  const own = new Map(counts.map((c) => [c.id, c.n]));
  // Changing a rule or deleting a batch leaves empty places behind; those would only be in the way.
  const kept = all.filter((p) => p.full || p.label || own.get(p.id) || drafts.some((d) => d.id === p.id));
  const places = all.filter((p) => kept.some((k) => k.path === p.path || k.path.startsWith(`${p.path} > `)));
  // A box holds what is in its columns.
  const count = (path: string) => places.filter((p) => p.path === path || p.path.startsWith(`${path} > `)).reduce((s, p) => s + (own.get(p.id) ?? 0), 0);
  return (
    <>
      <h1>Locations</h1>
      {rules.map(({ game, rule }) => (
        <section key={game.id} className="rules">
          <h2>How the shop&apos;s {game.shortName} cards are sorted</h2>
          <RuleForm key={JSON.stringify(rule)} gameId={game.id} ownerId={null} rule={rule} sortKeys={game.sortKeys} standard="Use the standard" />
        </section>))}
      <p className="muted">Boxes are created by themselves as cards are added. Consigned cards have their own, under the owner&apos;s name;
        change how those are sorted under <Link href="/consignment">Consignment</Link>.</p>
      <p className="muted">Marking a box full opens the next one. If it filled up while putting away a batch, use the batch&apos;s <b>Sort into boxes</b> page
        instead, so the remaining cards move along.</p>
      {places.length === 0 ? <p className="muted">Nothing here yet. Add cards to a batch first.</p> : (
        <table>
          <thead><tr><th className="num">Cards here</th><th>Location</th><th /><th /></tr></thead>
          <tbody>{places.map((p) => (
            <tr key={p.id}>
              <td className="num" data-label="Cards">{count(p.path)}</td><td>{p.path}{p.label && <small> ({p.name})</small>}{p.full && " (full)"}</td>
              <td>{p.boxNumber !== null && <RenameBox boxId={p.id} label={p.label} standard={p.name} />}</td>
              <td>{p.boxNumber !== null && <form action={setBoxFull.bind(null, p.id, !p.full)}><button className="quiet">{p.full ? "Has room again" : "Mark full"}</button></form>}</td>
            </tr>))}</tbody>
        </table>)}
    </>
  );
}

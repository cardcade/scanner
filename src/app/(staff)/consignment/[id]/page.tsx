import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { owner } from "@/db/schema";
import { games } from "@/games";
import { getRule } from "@/inventory/rules";
import { requireStaff } from "@/staff";
import { saveOwner } from "../../actions";
import { RuleForm } from "../../rule-form";
import { OwnerName } from "../owner-name";

export default async function Owner({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) notFound();
  const db = getDb();
  const [who] = await db.select().from(owner).where(eq(owner.id, id));
  if (!who) notFound();
  const rules = await Promise.all(Object.values(games).map(async (game) => ({ game, rule: await getRule(db, game.id, id) })));
  return (
    <>
      <h1>{who.name}</h1>
      <p><Link href="/consignment">All owners</Link> · <Link href={`/stock?owner=${id}`}>See their cards</Link></p>
      <OwnerName key={who.name} action={saveOwner.bind(null, id)} name={who.name} button="Rename" />
      {rules.map(({ game, rule }) => (
        <section key={game.id} className="rules">
          <h2>How their {game.shortName} cards are sorted</h2>
          <p className="muted">{rule.custom ? "This person has their own rule." : "Standard for consignment: one folder, in the same order as the shop's cards."}</p>
          <RuleForm key={JSON.stringify(rule)} gameId={game.id} ownerId={id} rule={rule} sortKeys={game.sortKeys} standard="Use the standard" />
        </section>))}
    </>
  );
}

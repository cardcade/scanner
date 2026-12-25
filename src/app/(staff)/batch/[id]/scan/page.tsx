import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db";
import { intakeBatch } from "@/db/schema";
import { getGame } from "@/games";
import { listLocations } from "@/inventory/locations";
import { requireStaff } from "@/staff";
import { Scanner } from "./scanner";

export default async function Scan({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) notFound();
  const db = getDb();
  const [batch] = await db.select().from(intakeBatch).where(eq(intakeBatch.id, id));
  if (!batch) notFound();
  const places = await listLocations(db);
  if (batch.status !== "draft" || !places.length) redirect(`/batch/${id}`);
  const game = getGame(batch.gameId);
  const box = places.find((p) => !places.some((o) => o.path.startsWith(`${p.path} > `))) ?? places[0];
  return <Scanner batchId={id} title={batch.source} gameId={game.id} finishes={game.finishes} languages={game.languages} places={places} startAt={box.id} />;
}

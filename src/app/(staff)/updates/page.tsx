import { getDb } from "@/db";
import { games } from "@/games";
import { requireStaff } from "@/staff";
import { updateStatus } from "@/updates";
import { GameUpdates } from "./panel";

export default async function Updates() {
  await requireStaff();
  const list = await Promise.all(Object.values(games).map(async (g) => ({ id: g.id, name: g.name, status: await updateStatus(getDb(), g.id) })));
  return (
    <>
      <h1>Updates</h1>
      {list.map((g) => <GameUpdates key={g.id} gameId={g.id} name={g.name} initial={g.status} />)}
    </>
  );
}

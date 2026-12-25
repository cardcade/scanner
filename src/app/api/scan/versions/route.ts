import { getDb } from "@/db";
import { games } from "@/games";
import { printingsForLook } from "@/inventory/search";
import { currentStaff } from "@/staff";

export async function GET(request: Request) {
  if (!(await currentStaff())) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const game = params.get("game") ?? "", look = Number(params.get("look"));
  if (!Object.hasOwn(games, game) || !Number.isInteger(look) || look < 1 || look > 2 ** 31 - 1)
    return Response.json({ error: "Bad request" }, { status: 400 });
  return Response.json(await printingsForLook(getDb(), game, look));
}

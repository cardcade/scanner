import { getDb } from "@/db";
import { games } from "@/games";
import { searchPrintings } from "@/inventory/search";
import { currentStaff } from "@/staff";

export async function GET(request: Request) {
  if (!(await currentStaff())) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const game = params.get("game") ?? "";
  if (!Object.hasOwn(games, game)) return Response.json({ error: "Unknown game" }, { status: 400 });
  return Response.json(await searchPrintings(getDb(), game, (params.get("q") ?? "").slice(0, 100)));
}

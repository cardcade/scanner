import { z } from "zod";
import { getDb } from "@/db";
import { games } from "@/games";
import { currentStaff } from "@/staff";
import { runUpdate, updateStatus } from "@/updates";

export const maxDuration = 300;

const input = z.object({
  game: z.string().refine((g) => Object.hasOwn(games, g)),
  task: z.enum(["cards", "prices", "scanner"]),
  sets: z.array(z.string().toLowerCase().regex(/^[a-z0-9]{2,10}$/)).max(20).optional(),
});

export async function POST(request: Request) {
  if (!(await currentStaff())) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Set codes look like: hob, hoc" }, { status: 400 });
  const { game, ...task } = parsed.data;
  try {
    const result = await runUpdate(getDb(), game, task);
    return Response.json({ ...result, status: await updateStatus(getDb(), game) });
  } catch (e) {
    console.error("Update failed:", e);
    return Response.json({ error: `Update failed: ${(e as Error).message.split("\n")[0].slice(0, 200)}` }, { status: 500 });
  }
}

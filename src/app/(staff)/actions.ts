"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { CONDITIONS } from "@/db/schema";
import { setBoxFull as markBox } from "@/inventory/boxes";
import * as intake from "@/inventory/intake";
import { requireStaff } from "@/staff";

export type Result = { error?: string };
const id = z.coerce.number().int().positive();

const lineInput = z.object({
  batchId: id, printingId: id, finish: z.string().max(40), condition: z.enum(CONDITIONS),
  language: z.string().max(10), quantity: z.number().int().min(1).max(9999),
});

/** Turns problems staff can fix into messages; real bugs still surface as errors. */
async function attempt(work: () => Promise<unknown>): Promise<Result> {
  try {
    await work();
    return {};
  } catch (e) {
    if (e instanceof intake.InventoryError) return { error: e.message };
    throw e;
  }
}

export async function createBatch(form: FormData) {
  const staff = await requireStaff();
  const input = z.object({ gameId: z.string().max(40), source: z.string().trim().min(1).max(200) })
    .parse({ gameId: form.get("gameId"), source: form.get("source") });
  redirect(`/batch/${await intake.createBatch(getDb(), staff.id, input)}`);
}

export async function addLine(input: z.input<typeof lineInput>): Promise<Result & { lineId?: number }> {
  const staff = await requireStaff();
  const line = lineInput.parse(input);
  let lineId: number | undefined;
  const result = await attempt(async () => { lineId = await intake.addLine(getDb(), staff.id, line); });
  revalidatePath(`/batch/${line.batchId}`);
  return { ...result, lineId };
}

export async function updateLine(batchId: number, lineId: number, change: intake.LineChange): Promise<Result> {
  await requireStaff();
  const fields = lineInput.pick({ printingId: true, finish: true, condition: true, language: true, quantity: true }).partial().parse(change);
  const result = await attempt(() => intake.updateLine(getDb(), id.parse(batchId), id.parse(lineId), fields));
  revalidatePath(`/batch/${batchId}`);
  return result;
}

export async function removeLine(batchId: number, lineId: number): Promise<Result> {
  await requireStaff();
  const result = await attempt(() => intake.removeLine(getDb(), id.parse(batchId), id.parse(lineId)));
  revalidatePath(`/batch/${batchId}`);
  return result;
}

export async function commitBatch(batchId: number, cost: string): Promise<Result> {
  const staff = await requireStaff();
  const text = cost.replace(/[$,\s]/g, "");
  if (text && !/^\d{1,9}(\.\d{1,2})?$/.test(text)) return { error: "Enter the total paid as an amount, like 125.50." };
  const result = await attempt(() => intake.commitBatch(getDb(), staff.id, id.parse(batchId), text ? Number(text) : null));
  revalidatePath("/", "layout");
  return result;
}

/** The box filled up at this line while putting the batch away. */
export async function boxFullAt(batchId: number, lineId: number): Promise<Result> {
  await requireStaff();
  const result = await attempt(() => intake.boxFullAt(getDb(), id.parse(batchId), id.parse(lineId)));
  revalidatePath("/", "layout");
  return result;
}

export async function setBoxFull(boxId: number, full: boolean) {
  await requireStaff();
  await markBox(getDb(), id.parse(boxId), z.boolean().parse(full));
  revalidatePath("/", "layout");
}

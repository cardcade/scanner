"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { CONDITIONS } from "@/db/schema";
import { renameBox as nameBox, setBoxFull as markBox, setRule } from "@/inventory/boxes";
import { CONTAINERS } from "@/inventory/containers";
import { InventoryError } from "@/inventory/error";
import * as intake from "@/inventory/intake";
import { addOwner, renameOwner } from "@/inventory/owners";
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
    if (e instanceof InventoryError) return { error: e.message };
    throw e;
  }
}

export async function createBatch(form: FormData) {
  const staff = await requireStaff();
  const input = z.object({ gameId: z.string().max(40), source: z.string().trim().min(1).max(200), ownerId: id.nullable() })
    .parse({ gameId: form.get("gameId"), source: form.get("source"), ownerId: form.get("ownerId") || null });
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

export async function renameBox(boxId: number, name: string): Promise<Result> {
  await requireStaff();
  const result = await attempt(() => nameBox(getDb(), id.parse(boxId), z.string().trim().max(60).parse(name)));
  revalidatePath("/", "layout");
  return result;
}

export async function deleteBatch(batchId: number): Promise<Result> {
  const staff = await requireStaff();
  const result = await attempt(() => intake.deleteBatch(getDb(), staff.id, id.parse(batchId)));
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect("/");
}

/** Adds a consignor, or renames one. */
export async function saveOwner(ownerId: number | null, _before: Result, form: FormData): Promise<Result> {
  await requireStaff();
  const name = z.string().max(100).parse(form.get("name")).trim();
  if (!name) return { error: "Enter a name." };
  const result = await attempt(() => (ownerId === null ? addOwner(getDb(), name) : renameOwner(getDb(), id.parse(ownerId), name)));
  revalidatePath("/", "layout");
  return result;
}

const ruleInput = z.object({ keys: z.array(z.string().max(40)).max(10), container: z.enum(CONTAINERS), separate: z.boolean() });

/** Null goes back to the standard rule. */
export async function saveRule(gameId: string, ownerId: number | null, rule: z.input<typeof ruleInput> | null): Promise<Result> {
  await requireStaff();
  const result = await attempt(() => setRule(getDb(), z.string().max(40).parse(gameId), id.nullable().parse(ownerId), ruleInput.nullable().parse(rule)));
  revalidatePath("/", "layout");
  return result;
}

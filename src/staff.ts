import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/auth";

export async function currentStaff() {
  return (await getAuth().api.getSession({ headers: await headers() }))?.user ?? null;
}
/** Every page and action starts here. */
export async function requireStaff() {
  return (await currentStaff()) ?? redirect("/login");
}

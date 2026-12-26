import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { ReactNode } from "react";
import { getAuth } from "@/auth";
import { getDb } from "@/db";
import { games } from "@/games";
import { refreshPricesIfOld } from "@/pricing/update";
import { requireStaff } from "@/staff";
import { Coin } from "../coin";
import { Nav } from "./nav";

async function signOut() {
  "use server";
  await getAuth().api.signOut({ headers: await headers() });
  redirect("/login");
}

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const staff = await requireStaff();
  // Runs after the page is sent, so nobody waits for it.
  after(async () => {
    for (const id of Object.keys(games)) await refreshPricesIfOld(getDb(), id).catch((e) => console.error(`${id} prices not updated:`, e));
  });
  return (
    <>
      <header className="bar">
        <Link href="/" className="brand"><Coin size={44} />Cardcade</Link>
        <Nav />
        <form action={signOut}><span>{staff.name}</span><button className="quiet">Sign out</button></form>
      </header>
      <main>{children}</main>
    </>
  );
}

"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const PAGES = [
  { href: "/", name: "Add cards" }, { href: "/stock", name: "Stock" }, { href: "/locations", name: "Locations" },
  { href: "/consignment", name: "Consignment" }, { href: "/updates", name: "Updates" },
];

export function Nav() {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // On a phone the menu scrolls sideways; keep the current page's tab in view.
  useEffect(() => { nav.current?.querySelector("[aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [path]);
  const here = (href: string) => (href === "/" ? path === "/" || path.startsWith("/batch") : path.startsWith(href));
  return <nav ref={nav}>{PAGES.map((p) => <Link key={p.href} href={p.href} aria-current={here(p.href) ? "page" : undefined}>{p.name}</Link>)}</nav>;
}

"use client";
import { useEffect, useRef, useState } from "react";
import type { Task, updateStatus } from "@/updates";

type Status = Awaited<ReturnType<typeof updateStatus>>;

export function GameUpdates({ gameId, name, initial }: { gameId: string; name: string; initial: Status }) {
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean }>({ text: "" });
  const [sets, setSets] = useState("");
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);

  async function run(label: string, task: Task) {
    setBusy(label);
    setMessage({ text: "" });
    try {
      for (let more = true; more && !left.current;) {
        const res = await fetch("/api/updates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game: gameId, ...task }) });
        const body = await res.json().catch(() => ({ error: "It took too long and was stopped. Press the button again to carry on; finished work is kept." }));
        if (!res.ok || body.error) throw new Error(body.error);
        setStatus(body.status);
        setMessage({ text: body.text });
        more = body.more;
      }
    } catch (e) {
      setMessage({ text: (e as Error).message || "Update failed. Try again.", bad: true });
    }
    setBusy(null);
  }
  const codes = sets.split(/[\s,]+/).filter(Boolean);
  const { ready, total } = status.scan;

  return (
    <section className="entry updates">
      <h2>{name}</h2>
      <div>
        <p><b>Cards:</b> {status.cards.toLocaleString("en")} printings{status.newestSet && `, newest set ${status.newestSet}`}</p>
        <div className="row">
          <button disabled={!!busy} onClick={() => run("cards", { task: "cards" })}>{busy === "cards" ? "Updating..." : "Update all cards"}</button>
          <label>Or only these sets<input value={sets} onChange={(e) => setSets(e.target.value)} placeholder="hob, hoc" autoComplete="off" /></label>
          <button disabled={!!busy || !codes.length} onClick={() => run("sets", { task: "cards", sets: codes })}>{busy === "sets" ? "Adding..." : "Add sets"}</button>
        </div>
      </div>
      <div>
        <p><b>Scanner:</b> {ready.toLocaleString("en")} of {total.toLocaleString("en")} pictures ready</p>
        <progress value={ready} max={total || 1} aria-label="Scanner pictures ready" />
        <p><button disabled={!!busy || ready >= total} onClick={() => run("scanner", { task: "scanner" })}>{busy === "scanner" ? "Preparing... keep this page open" : "Prepare scanner"}</button></p>
      </div>
      <div>
        <p><b>Prices:</b> {status.prices}. They update by themselves.</p>
        <button disabled={!!busy} onClick={() => run("prices", { task: "prices" })}>{busy === "prices" ? "Fetching..." : "Fetch prices now"}</button>
      </div>
      <p className={message.bad ? "error" : "status"} role="status">{message.text}</p>
    </section>
  );
}

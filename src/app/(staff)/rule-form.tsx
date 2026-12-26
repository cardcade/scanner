"use client";
import { useState, useTransition } from "react";
import { CONTAINERS, type Container } from "@/inventory/containers";
import { saveRule } from "./actions";

type Rule = { keys: string[]; container: Container; separate: boolean };
type Props = {
  gameId: string; ownerId: number | null; rule: Rule & { custom: boolean };
  sortKeys: { code: string; name: string }[]; standard: string;
};
const LABELS = ["Sort first by", "Then by", "Then by (optional)"];

/** Chooses how one owner's cards of one game are sorted. */
export function RuleForm({ gameId, ownerId, rule, sortKeys, standard }: Props) {
  const [keys, setKeys] = useState(rule.keys);
  const [container, setContainer] = useState(rule.container);
  const [separate, setSeparate] = useState(rule.separate);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, start] = useTransition();
  const name = (code?: string) => sortKeys.find((k) => k.code === code)?.name.toLowerCase();
  const plural = { Box: "boxes", Binder: "binders", Folder: "folders" }[container];

  /** Picking something already used elsewhere swaps the two, so "color, then rarity" is one change. */
  function choose(at: number, code: string) {
    setMessage(null);
    const next = [...keys];
    const other = next.indexOf(code);
    if (code && other >= 0 && at < next.length) next[other] = next[at];
    else if (other >= 0) return;
    if (code) next[at] = code; else next.splice(at, 1);
    setKeys(next);
  }
  function save(value: Rule | null) {
    if (!confirm("Change how these cards are sorted? Batches that are not in stock yet get new places, even cards you already put away. Cards in stock stay where they are.")) return;
    start(async () => {
      try {
        const { error } = await saveRule(gameId, ownerId, value);
        setMessage(error ? { text: error, bad: true } : { text: "Saved." });
      } catch { setMessage({ text: "Could not confirm. Reload the page to see whether it was saved.", bad: true }); }
    });
  }

  return (
    <form className="entry rule" onSubmit={(e) => { e.preventDefault(); save({ keys, container, separate }); }}>
      <div className="row">
        {LABELS.slice(0, sortKeys.length).map((label, i) => (
          <label key={label}>{label}
            <select value={keys[i] ?? ""} onChange={(e) => choose(i, e.target.value)}>
              {i > 1 && <option value="">Nothing else</option>}
              {sortKeys.filter((k) => i < 2 || k.code === keys[i] || !keys.includes(k.code)).map((k) => <option key={k.code} value={k.code}>{k.name}</option>)}
            </select>
          </label>))}
        <label>Kept in
          <select value={container} onChange={(e) => { setContainer(e.target.value as Container); setMessage(null); }}>
            {CONTAINERS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <label className="tick"><input type="checkbox" checked={separate} onChange={(e) => { setSeparate(e.target.checked); setMessage(null); }} />
        Separate {plural} for each {name(keys[0])}</label>
      <p className="muted">{separate
        ? `Each ${name(keys[0])} has its own ${plural}, with a column for each ${name(keys[1])}.`
        : `Everything goes in the same ${container.toLowerCase()}, with a section for each ${name(keys[0])} and ${name(keys[1])}.`}
        {" "}{keys[2] ? `Inside that, cards are sorted by ${name(keys[2])}, then A–Z.` : "Inside that, cards are A–Z."}</p>
      <div className="row">
        <button className="primary" disabled={busy}>Save rule</button>
        {rule.custom && <button type="button" className="quiet" disabled={busy} onClick={() => save(null)}>{standard}</button>}
      </div>
      {message && <p className={message.bad ? "error" : "status"} role="status">{message.text}</p>}
    </form>
  );
}

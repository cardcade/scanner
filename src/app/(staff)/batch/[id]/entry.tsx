"use client";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import type { Finish } from "@/games/types";
import type { SearchResult } from "@/inventory/search";
import { showPrices } from "@/pricing/price";
import { Coin } from "../../../coin";
import { addLine, boxFullAt, commitBatch, removeLine } from "../../actions";

const CONDITIONS = [
  { code: "NM", key: "n", name: "Near Mint" }, { code: "LP", key: "l", name: "Lightly Played" },
  { code: "MP", key: "m", name: "Moderately Played" }, { code: "HP", key: "h", name: "Heavily Played" },
  { code: "DMG", key: "d", name: "Damaged" },
] as const;

type Props = { batchId: number; gameId: string; finishes: Finish[]; languages: { code: string; name: string }[] };

export function Entry({ batchId, gameId, finishes, languages }: Props) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; results: SearchResult[] }>({ query: "", results: [] });
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<SearchResult | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean; added?: number } | null>(null);
  const [saving, startSaving] = useTransition();
  const busy = useRef(false);
  const enterWhenReady = useRef(false);
  // These carry over from card to card.
  const [wantedFinish, setWantedFinish] = useState(finishes[0].code);
  const [condition, setCondition] = useState<(typeof CONDITIONS)[number]["code"]>("NM");
  const [language, setLanguage] = useState(languages[0].code);
  const [quantity, setQuantity] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const text = query.trim();
  const current = found.query === text;
  const results = text.length < 2 ? [] : found.results;
  const finish = picked?.finishes.some((f) => f.code === wantedFinish) ? wantedFinish : picked?.finishes[0]?.code ?? wantedFinish;

  function pick(card: SearchResult) {
    setPicked(card);
    setQuantity("");
    if (card.language !== languages[0].code) setLanguage(card.language);
  }

  useEffect(() => {
    if (text.length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?${new URLSearchParams({ game: gameId, q: text })}`, { signal: abort.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        setFound({ query: text, results: body });
        setCursor(0);
        setMessage(null);
        if (enterWhenReady.current && body[0]) pick(body[0]);
        enterWhenReady.current = false;
      } catch (e) {
        if (!abort.signal.aborted) setMessage({ text: (e as Error).message || "Search failed. Check the connection.", bad: true });
      }
    }, 150);
    return () => { clearTimeout(timer); abort.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, gameId]);

  useEffect(() => { (picked ? panel : input).current?.focus(); }, [picked]);
  useEffect(() => { document.getElementById(`result-${cursor}`)?.scrollIntoView({ block: "nearest" }); }, [cursor]);

  function searchKey(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step && results.length) {
      e.preventDefault();
      setCursor((c) => Math.min(Math.max(c + step, 0), results.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      // Fast typists press Enter before results arrive; never pick from an older search.
      if (current && results[cursor]) pick(results[cursor]);
      else if (!current && text.length >= 2) enterWhenReady.current = true;
    }
  }

  function save() {
    if (!picked || busy.current) return;
    const count = quantity === "" ? 1 : Number(quantity);
    if (count < 1) return setMessage({ text: "Quantity must be at least 1.", bad: true });
    busy.current = true;
    startSaving(async () => {
      try {
        const { error } = await addLine({ batchId, printingId: picked.id, finish, condition, language, quantity: count });
        if (error) return setMessage({ text: error, bad: true });
        setMessage({ text: `Added ${count} × ${picked.name} (${picked.set.toUpperCase()} ${picked.number}, ${finishes.find((f) => f.code === finish)?.name}, ${condition})`, added: Date.now() });
        if (picked.language !== languages[0].code) setLanguage(languages[0].code);
        setQuery("");
        setPicked(null);
      } catch {
        setMessage({ text: "Not saved. Check the connection, then look at the list below before trying again.", bad: true });
      } finally {
        busy.current = false;
      }
    });
  }

  function panelKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") return setPicked(null);
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "SELECT" || (tag === "BUTTON" && e.key === "Enter")) return;
    const key = e.key.toLowerCase();
    const cond = CONDITIONS.find((c) => c.key === key);
    if (e.key === "Enter") save();
    else if (/^\d$/.test(key)) setQuantity((q) => (q + key).replace(/^0+/, "").slice(0, 4));
    else if (e.key === "Backspace") setQuantity((q) => q.slice(0, -1));
    else if (cond) setCondition(cond.code);
    else if (key === "f" && picked) {
      const list = picked.finishes.map((f) => f.code);
      setWantedFinish(list[(list.indexOf(finish) + 1) % list.length]);
    } else return;
    e.preventDefault();
  }

  return (
    <section className="entry">
      <div className="row">
        <label className="grow">Find a card
          <input ref={input} value={query} onChange={(e) => { setQuery(e.target.value); setPicked(null); enterWhenReady.current = false; }}
            onKeyDown={searchKey} placeholder="Set and number (frc 21) or name (sol ring)" autoFocus autoComplete="off" spellCheck={false} />
        </label>
      </div>
      <p className={message?.bad ? "error" : "status"} role="status">{message?.added && <Coin key={message.added} size={22} flip />}{message?.text ?? " "}</p>

      {picked ? (
        <div className="panel" ref={panel} tabIndex={-1} onKeyDown={panelKey}>
          {picked.image ? <img src={picked.image} alt="" width={146} height={204} /> : <div className="noimage">No image</div>}
          <div>
            <h2>{picked.altName ? `${picked.altName} (${picked.name})` : picked.name}</h2>
            <p className="muted">{picked.setName} · {picked.set.toUpperCase()} {picked.number} · {picked.rarity}</p>
            <fieldset><legend>Finish <kbd>F</kbd></legend>
              {picked.finishes.map((f) => (
                <button type="button" key={f.code} aria-pressed={f.code === finish} onClick={() => { setWantedFinish(f.code); panel.current?.focus(); }}>
                  {finishes.find((x) => x.code === f.code)?.name ?? f.code} <small>{showPrices(f)}</small>
                </button>))}
            </fieldset>
            <fieldset><legend>Condition</legend>
              {CONDITIONS.map((c) => (
                <button type="button" key={c.code} aria-pressed={c.code === condition} title={c.name}
                  onClick={() => { setCondition(c.code); panel.current?.focus(); }}>{c.code} <kbd>{c.key.toUpperCase()}</kbd></button>))}
            </fieldset>
            <div className="row">
              <label>Language
                <select value={language} onChange={(e) => { setLanguage(e.target.value); panel.current?.focus(); }}>
                  {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                </select>
              </label>
              <div className="qty" aria-live="polite"><span>Quantity (type a number)</span><strong>{quantity || 1}</strong></div>
              <button type="button" className="primary" disabled={saving} onClick={save}>{saving ? "Adding..." : "Add"} <kbd>Enter</kbd></button>
              <button type="button" className="quiet" onClick={() => setPicked(null)}>Back <kbd>Esc</kbd></button>
            </div>
          </div>
        </div>
      ) : results.length > 0 ? (
        <ol className="results">
          {results.map((r, i) => (
            <li key={r.id} id={`result-${i}`}>
              <button type="button" tabIndex={-1} aria-current={i === cursor} onClick={() => pick(r)}>
                {r.image ? <img src={r.image} alt="" loading="lazy" width={146} height={204} /> : <div className="noimage">No image</div>}
                <b>{r.set.toUpperCase()} {r.number}</b><span>{r.altName ?? r.name}</span><small>{r.setName}</small>
              </button>
            </li>))}
        </ol>
      ) : text.length >= 2 && current ? <p className="muted">No card matches “{text}”. Try part of the name, or the set code and number.</p> : null}
      {!picked && results.length === 60 && <p className="muted">Showing the first 60. Add a set code to narrow it down.</p>}
    </section>
  );
}

export function RemoveLine({ batchId, lineId, name }: { batchId: number; lineId: number; name: string }) {
  const [busy, start] = useTransition();
  return <button className="quiet" disabled={busy} aria-label={`Remove ${name}`}
    onClick={() => start(async () => { const { error } = await removeLine(batchId, lineId); if (error) alert(error); })}>Remove</button>;
}

export function BoxFull({ batchId, lineId, name, box, container }: { batchId: number; lineId: number; name: string; box: string; container: string }) {
  const [busy, start] = useTransition();
  return <button className="quiet" disabled={busy} aria-label={`${box} is full before ${name}`}
    onClick={() => {
      if (!confirm(`Is ${box} full? ${name} and the cards after it will go into the next ${container.toLowerCase()}.`)) return;
      start(async () => {
        try { const { error } = await boxFullAt(batchId, lineId); if (error) alert(error); }
        catch { alert("Could not confirm. Reload the page to see whether it went through."); }
      });
    }}>{container} full before this</button>;
}

export function Commit({ batchId, count, consigned }: { batchId: number; count: number; consigned: boolean }) {
  const [cost, setCost] = useState("");
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  return (
    <form className="row commit" onSubmit={(e) => {
      e.preventDefault();
      if (!confirm(`Put ${count} cards into stock? The batch can't be edited afterwards.`)) return;
      start(async () => {
        try { setError((await commitBatch(batchId, cost)).error ?? ""); }
        catch { setError("Could not confirm. Reload the page to see whether it went through."); }
      });
    }}>
      {!consigned && <label>Total paid (optional)<input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="125.50" /></label>}
      <button className="primary" disabled={busy}>Put {count} cards into stock</button>
      {!consigned && <p className="muted">The amount is split across the cards by sell price.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

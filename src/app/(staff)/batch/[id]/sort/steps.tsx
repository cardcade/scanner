"use client";
import { useState, type KeyboardEvent } from "react";
import { Coin } from "../../../../coin";
import { BoxFull, Commit } from "../entry";

export type Step = {
  id: number; quantity: number; title: string; printing: string; details: string; image: string | null;
  box: string; column: string | null;
  /** "Box", "Binder" or "Folder"; null for cards placed by hand before sorted boxes. */
  container: string | null;
};
type Props = { batchId: number; draft: boolean; consigned: boolean; steps: Step[]; startAt: number };

/** Walks through the sorted pile one card at a time. */
export function Steps({ batchId, draft, consigned, steps, startAt }: Props) {
  // Kept as a line, not a position, so it still points at the same card when the list changes.
  const [lineId, setLineId] = useState(startAt);
  const [done, setDone] = useState(false);
  const at = Math.max(steps.findIndex((s) => s.id === lineId), 0);
  const step = steps[at];
  const cards = (list: Step[]) => list.reduce((s, x) => s + x.quantity, 0);

  function go(to: number) {
    if (to < 0) return;
    setDone(to >= steps.length);
    if (to >= steps.length) return;
    setLineId(steps[to].id);
    window.history.replaceState(null, "", `?card=${steps[to].id}`); // a reload carries on here
  }
  const next = () => { if (!done) go(at + 1); };
  const back = () => (done ? setDone(false) : go(at - 1));
  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "ArrowRight") next();
    else if (e.key === "ArrowLeft") back();
    else return;
    e.preventDefault();
  }

  return (
    <section className="entry steps" onKeyDown={key}>
      <progress value={done ? steps.length : at} max={steps.length} aria-label="Put away so far" />
      {done ? (
        <>
          <Coin size={72} flip />
          <h2>All {cards(steps)} cards have a place</h2>
          <div className="row"><button type="button" autoFocus onClick={back}>Back</button></div>
          {draft && <Commit batchId={batchId} count={cards(steps)} consigned={consigned} />}
        </>
      ) : (
        <>
          <p className="muted">Card {at + 1} of {steps.length}</p>
          <div className="panel">
            <div>{step.image ? <img key={step.id} src={step.image} alt="" width={244} height={340} /> : <div className="noimage">No image</div>}</div>
            <div aria-live="polite">
              <h2>{step.quantity > 1 && `${step.quantity} × `}{step.title}</h2>
              <p className="muted">{step.printing}<br />{step.details}</p>
              <p className="place"><span>Put in</span><strong>{step.box}</strong>{step.column && <strong>{step.column}</strong>}</p>
            </div>
          </div>
          <div className="row">
            <button type="button" disabled={at === 0} onClick={back}>Back</button>
            <button type="button" className="primary" autoFocus onClick={next}>{at + 1 === steps.length ? "Finish" : "Next card"}</button>
            {draft && step.container && <BoxFull container={step.container} batchId={batchId} lineId={step.id} name={step.title} box={step.box} />}
          </div>
        </>)}
    </section>
  );
}

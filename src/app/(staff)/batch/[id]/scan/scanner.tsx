"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Finish } from "@/games/types";
import type { Place } from "@/inventory/locations";
import type { SearchResult } from "@/inventory/search";
import { priceFor, showPrice } from "@/pricing/price";
import { CARD_RATIO, GUIDE_HEIGHT, type Guide } from "@/scan/detect";
import type { Match } from "@/scan/match";
import { Tracker } from "@/scan/tracker";
import { chooseVersion } from "@/scan/versions";
import type { FromWorker } from "@/scan/worker";
import { addLine, removeLine, updateLine } from "../../../actions";

const CONDITIONS = ["NM", "LP", "MP", "HP", "DMG"] as const;
const IDLE_MS = 90_000;

// The analysed area is a little larger than the outline, so the card's edges are always inside it.
const guide: Guide = { width: GUIDE_HEIGHT * CARD_RATIO, height: GUIDE_HEIGHT, x: 0, y: 0 };
const VIEW = { width: Math.round(guide.width * 1.5), height: Math.round(guide.height * 1.35) };
guide.x = (VIEW.width - guide.width) / 2;
guide.y = (VIEW.height - guide.height) / 2;

type Scanned = {
  lineId: number; card: SearchResult; versions: SearchResult[]; finish: string;
  condition: (typeof CONDITIONS)[number]; quantity: number; unsure: boolean;
};
type Props = {
  batchId: number; title: string; gameId: string; finishes: Finish[]; languages: { code: string; name: string }[];
  places: Place[]; startAt: number;
};

const price = (s: Scanned) => priceFor(s.card.finishes.find((f) => f.code === s.finish)?.prices, s.condition);

export function Scanner({ batchId, title, gameId, finishes, languages, places, startAt }: Props) {
  const [state, setState] = useState<"off" | "starting" | "on">("off");
  const [message, setMessage] = useState<{ text: string; bad?: boolean }>({ text: "Lay a card inside the outline. It is added by itself." });
  const [scanned, setScanned] = useState<Scanned[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [flash, setFlash] = useState(0);
  const [torch, setTorch] = useState<boolean | null>(null); // null: this phone has no controllable light
  // Used for every new card until changed
  const [finish, setFinish] = useState(finishes[0].code);
  const [condition, setCondition] = useState<(typeof CONDITIONS)[number]>("NM");
  const [language, setLanguage] = useState(languages[0].code);
  const [locationId, setLocationId] = useState(startAt);
  const [setLock, setSetLock] = useState("");

  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const worker = useRef<Worker | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastAdd = useRef(0);
  const running = useRef(false);

  const stop = useCallback(() => {
    running.current = false;
    clearTimeout(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    worker.current?.terminate();
    worker.current = null;
    setTorch(null);
    setState("off");
  }, []);
  useEffect(() => stop, [stop]);

  function signal(good: boolean) {
    navigator.vibrate?.(good ? 40 : [60, 60, 60]);
    const ctx = audio.current;
    if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.value = good ? 1200 : 300;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  }

  async function add(match: Match) {
    try {
      const res = await fetch(`/api/scan/versions?${new URLSearchParams({ game: gameId, look: String(match.look) })}`);
      const versions = await res.json();
      if (!res.ok) throw new Error(versions.error);
      const sets = setLock.toLowerCase().split(/[\s,]+/).filter(Boolean);
      const choice = chooseVersion(versions, sets, finish);
      if (!choice) {
        signal(false);
        return setMessage({ text: versions.length ? `${versions[0].name} is not in ${sets.join(", ").toUpperCase()}. Not added.` : "That card is no longer listed. Not added.", bad: true });
      }
      const { card } = choice;
      const { error, lineId } = await addLine({
        batchId, printingId: card.id, finish: choice.finish, condition, quantity: 1, locationId,
        language: card.language !== languages[0].code ? card.language : language,
      });
      if (error || !lineId) throw new Error(error);
      setScanned((list) => [{ lineId, card, versions, finish: choice.finish, condition, quantity: 1, unsure: choice.unsure }, ...list]);
      const wrongFinish = choice.finish !== finish ? ` Only sold as ${finishes.find((f) => f.code === choice.finish)?.name.toLowerCase()}.` : "";
      setMessage({ text: `${card.altName ?? card.name} added.${wrongFinish}`, bad: !!wrongFinish });
      setFlash((n) => n + 1);
      signal(!wrongFinish);
    } catch (e) {
      signal(false);
      setMessage({ text: (e as Error).message || "Not added. Check the connection and scan it again.", bad: true });
    }
  }
  const addRef = useRef(add);
  useEffect(() => { addRef.current = add; });

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia)
      return setMessage({ text: "The browser only allows the camera on a secure address (https://). See docs/scanner.md.", bad: true });
    setState("starting");
    running.current = true;
    audio.current ??= new AudioContext(); // must happen during the tap, or phones stay silent
    void audio.current.resume();
    try {
      const [media, index] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } })
          .then((m) => { stream.current = m; return m; }),
        fetch(`/api/scan/pictures?game=${gameId}`).then((r) => { if (!r.ok) throw new Error("Could not load the card pictures."); return r.arrayBuffer(); }),
      ]);
      if (!running.current) return media.getTracks().forEach((t) => t.stop()); // left the page meanwhile
      if (!index.byteLength) throw new Error("The picture index is empty. Run: bun run scan:index");
      const el = video.current!;
      el.srcObject = media;
      await el.play();
      const track = media.getVideoTracks()[0];
      track.addEventListener("ended", stop);
      if ((track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(false);

      const w = new Worker(new URL("../../../../../scan/worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      w.postMessage({ index }, [index]);
      const canvas = document.createElement("canvas");
      canvas.width = VIEW.width;
      canvas.height = VIEW.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const tracker = new Tracker();
      lastAdd.current = Date.now();

      const analyse = () => {
        if (!running.current) return;
        if (Date.now() - lastAdd.current > IDLE_MS) { stop(); return setMessage({ text: "Camera paused to save battery." }); }
        // Same crop the staff member sees: centred, filling the box
        const scale = Math.min(el.videoWidth / VIEW.width, el.videoHeight / VIEW.height);
        const sw = VIEW.width * scale, sh = VIEW.height * scale;
        ctx.imageSmoothingQuality = "medium";
        ctx.drawImage(el, (el.videoWidth - sw) / 2, (el.videoHeight - sh) / 2, sw, sh, 0, 0, VIEW.width, VIEW.height);
        const { data } = ctx.getImageData(0, 0, VIEW.width, VIEW.height);
        w.postMessage({ pixels: data.buffer, width: VIEW.width, height: VIEW.height, guide }, [data.buffer]);
      };
      w.onmessage = async ({ data }: MessageEvent<FromWorker>) => {
        const hit = tracker.next(data.match, performance.now());
        if (hit) {
          lastAdd.current = Date.now();
          await addRef.current(hit); // one at a time, so the list order matches the pile
        }
        timer.current = setTimeout(analyse, 60);
      };
      w.onerror = () => { stop(); setMessage({ text: "The scanner stopped. Start it again.", bad: true }); };
      setState("on");
      setMessage({ text: "Lay a card inside the outline. It is added by itself." });
      analyse();
    } catch (e) {
      const { name, message: text } = e as Error;
      stop();
      setMessage({ bad: true, text: name === "NotAllowedError" ? "Camera access was refused. Allow it in the browser's site settings."
        : name === "NotFoundError" ? "No camera found on this device." : text || "Could not start the camera." });
    }
  }

  async function change(item: Scanned, next: Partial<Scanned>) {
    const updated = { ...item, ...next };
    if (!updated.card.finishes.some((f) => f.code === updated.finish)) updated.finish = updated.card.finishes[0].code;
    const put = (value: Scanned) => setScanned((list) => list.map((s) => (s.lineId === item.lineId ? value : s)));
    put(updated);
    const { error } = await updateLine(batchId, item.lineId, {
      printingId: updated.card.id, finish: updated.finish, condition: updated.condition, quantity: updated.quantity,
    }).catch(() => ({ error: "Change not saved. Check the connection." }));
    if (error) { put(item); setMessage({ text: error, bad: true }); }
  }
  async function remove(item: Scanned) {
    const { error } = await removeLine(batchId, item.lineId).catch(() => ({ error: "Not removed. Check the connection." }));
    if (error) return setMessage({ text: error, bad: true });
    setScanned((list) => list.filter((s) => s.lineId !== item.lineId));
  }
  async function toggleTorch() {
    const on = !torch;
    try {
      await stream.current?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorch(on);
    } catch { setTorch(null); }
  }

  const count = scanned.reduce((s, x) => s + x.quantity, 0);
  const total = scanned.reduce((s, x) => s + x.quantity * (price(x) ?? 0), 0);
  const finishName = (code: string) => finishes.find((f) => f.code === code)?.name ?? code;

  return (
    <div className="scan">
      <div className="scanhead"><Link href={`/batch/${batchId}`}>Done</Link><span>{title}</span><b>{count} · ${total.toFixed(2)}</b></div>
      <div className="camera" style={{ aspectRatio: `${VIEW.width} / ${VIEW.height}` }}>
        <video ref={video} playsInline muted />
        <div className="outline" key={flash} data-flash={flash > 0} style={{
          left: `${(100 * guide.x) / VIEW.width}%`, top: `${(100 * guide.y) / VIEW.height}%`,
          width: `${(100 * guide.width) / VIEW.width}%`, height: `${(100 * guide.height) / VIEW.height}%` }} />
        {state !== "on" && <button className="primary" onClick={start} disabled={state === "starting"}>{state === "starting" ? "Starting..." : "Start camera"}</button>}
        {torch !== null && <button className="torch" aria-pressed={torch} onClick={toggleTorch}>Light</button>}
      </div>
      <p className={message.bad ? "error" : "status"} role="status">{message.text}</p>

      <div className="chips" role="group" aria-label="Finish for new cards">
        {finishes.map((f) => <button key={f.code} aria-pressed={f.code === finish} onClick={() => setFinish(f.code)}>{f.name}</button>)}
      </div>
      <details>
        <summary>{condition} · {setLock.trim() ? `only ${setLock.toUpperCase()}` : "any set"} · {languages.find((l) => l.code === language)?.name} · {places.find((p) => p.id === locationId)?.path}</summary>
      <div className="chips" role="group" aria-label="Condition for new cards">
        {CONDITIONS.map((c) => <button key={c} aria-pressed={c === condition} onClick={() => setCondition(c)}>{c}</button>)}
      </div>
      <div className="row">
        <label>Only these sets<input value={setLock} onChange={(e) => setSetLock(e.target.value)} placeholder="Any set" autoCapitalize="characters" autoComplete="off" /></label>
        <label>Language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label>
        <label className="grow">Put in<select value={locationId} onChange={(e) => setLocationId(Number(e.target.value))}>{places.map((p) => <option key={p.id} value={p.id}>{p.path}</option>)}</select></label>
      </div>
      </details>

      <ul className="scanned">
        {scanned.map((s) => (
          <li key={s.lineId}>
            <button className="line" aria-expanded={open === s.lineId} onClick={() => setOpen(open === s.lineId ? null : s.lineId)}>
              {s.card.image ? <img src={s.card.image} alt="" width={44} height={61} /> : <span className="noimage" />}
              <span><b>{s.card.altName ?? s.card.name}</b><small>{s.card.set.toUpperCase()} {s.card.number} · {finishName(s.finish)} · {s.condition}</small>
                {s.unsure && <small className="check">Check the set: {s.versions.length} versions look the same</small>}</span>
              <span className="num">{showPrice(price(s))}<small>×{s.quantity}</small></span>
            </button>
            {open === s.lineId && (
              <div className="edit">
                <div className="chips">
                  <button disabled={s.quantity <= 1} onClick={() => change(s, { quantity: s.quantity - 1 })} aria-label="One less">−</button>
                  <button disabled={s.quantity >= 9999} onClick={() => change(s, { quantity: s.quantity + 1 })} aria-label="One more">+1</button>
                  <button className="quiet" onClick={() => remove(s)}>Remove</button>
                </div>
                <div className="chips">{s.card.finishes.map((f) => <button key={f.code} aria-pressed={f.code === s.finish} onClick={() => change(s, { finish: f.code })}>{finishName(f.code)}</button>)}</div>
                <div className="chips">{CONDITIONS.map((c) => <button key={c} aria-pressed={c === s.condition} onClick={() => change(s, { condition: c })}>{c}</button>)}</div>
                {s.versions.length > 1 && <div className="chips versions">{s.versions.map((v) => (
                  <button key={v.id} aria-pressed={v.id === s.card.id} onClick={() => change(s, { card: v, unsure: false })}>
                    {v.set.toUpperCase()} {v.number}<small>{v.setName}</small></button>))}</div>}
              </div>)}
          </li>))}
      </ul>
    </div>
  );
}

"use client";
import { useState, useTransition } from "react";
import { renameBox } from "../actions";

/** `standard` is the name the app gave it, e.g. "Folder 1"; saving an empty name goes back to that. */
export function RenameBox({ boxId, label, standard }: { boxId: number; label: string | null; standard: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  if (!open) return <button className="quiet" aria-label={`Rename ${label ?? standard}`} onClick={() => setOpen(true)}>Rename</button>;
  return (
    <form className="row" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} onSubmit={(e) => {
      e.preventDefault();
      const name = String(new FormData(e.currentTarget).get("name"));
      start(async () => {
        try {
          const result = await renameBox(boxId, name);
          setError(result.error ?? "");
          if (!result.error) setOpen(false);
        } catch { setError("Could not confirm. Reload the page to see whether it was saved."); }
      });
    }}>
      <input name="name" aria-label={`New name for ${label ?? standard}`} defaultValue={label ?? ""} placeholder={standard} maxLength={60} autoFocus autoComplete="off" />
      <button disabled={busy}>Save</button>
      <button type="button" className="quiet" onClick={() => { setOpen(false); setError(""); }}>Cancel</button>
      {error && <span className="error" role="alert">{error}</span>}
    </form>
  );
}

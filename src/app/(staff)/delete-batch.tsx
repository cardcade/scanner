"use client";
import { useActionState } from "react";
import { deleteBatch } from "./actions";

export function DeleteBatch({ batchId, name, count, inStock }: { batchId: number; name: string; count: number; inStock: boolean }) {
  const [{ error }, action, busy] = useActionState(deleteBatch.bind(null, batchId), {});
  return (
    <form action={action} onSubmit={(e) => {
      const what = !count ? "It is empty." : inStock ? `Its ${count} cards are taken out of stock.` : `Its ${count} cards were not in stock yet.`;
      if (!confirm(`Delete batch #${batchId} ${name}? ${what} This can't be undone here.`)) e.preventDefault();
    }}>
      <button className="quiet" disabled={busy}>Delete batch</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

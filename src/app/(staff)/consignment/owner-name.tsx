"use client";
import { useActionState } from "react";
import type { Result } from "../actions";

type Props = { action: (before: Result, form: FormData) => Promise<Result>; name: string; button: string };

export function OwnerName({ action, name, button }: Props) {
  const [{ error }, submit, busy] = useActionState(action, {});
  return (
    <form action={submit}>
      <div className="row">
        <label className="grow">Name<input name="name" defaultValue={name} required maxLength={100} autoComplete="off" /></label>
        <button disabled={busy}>{button}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

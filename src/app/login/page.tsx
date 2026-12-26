"use client";
import { useState } from "react";
import { Coin } from "../coin";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <Coin size={136} flip />
      <h1>Cardcade</h1>
      <p className="muted">Card inventory</p>
      <form method="post" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError("");
        const form = new FormData(e.currentTarget);
        const res = await fetch("/api/auth/sign-in/email", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
        }).catch(() => null);
        if (res?.ok) { window.location.href = "/"; return; }
        setError(res?.status === 401 ? "Wrong email or password."
          : res?.status === 429 ? "Too many tries. Wait a minute." : "Could not sign in. Try again.");
        setBusy(false);
      }}>
        <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Sign in</button>
      </form>
    </main>
  );
}

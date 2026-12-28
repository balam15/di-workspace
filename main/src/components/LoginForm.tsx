"use client";
import React, { useState } from "react";
import { appPath } from "@/lib/paths";
import { api } from "@/lib/api";

export default function LoginForm() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.login(username.trim(), password);
      // Confirm that the browser accepted the cookie before navigating.
      try {
        await api.me();
      } catch {
        throw new Error("Sign-in succeeded, but the session could not be established. Check cookies and the HTTP/HTTPS configuration, then try again.");
      }
      // Use a fresh document request, not a potentially cached pre-login route.
      window.location.replace(appPath("/"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
      setBusy(false);
    }
  }

  return (
    <div className="loginwrap">
      <form className="logincard" onSubmit={submit}>
        <div className="brand workspace-brand"><img className="workspace-mark" src={appPath("/icons/di-workspace.svg")} alt="" width={36} height={36} draggable={false}/><span className="brand-full" aria-hidden="true">DI Workspace<small>DIGITAL INFRASTRUCTURE</small></span><span className="workspace-sr-only">DI Workspace</span></div>
        <h1 className="logintitle">Sign in</h1>
        <p className="loginsub">Use your account or directory (LDAP) credentials.</p>

        {error && <div className="loginerror" role="alert">{error}</div>}

        <label className="field wide">Username
          <input name="username" autoComplete="username" autoFocus value={username}
            onChange={(e) => setUsername(e.target.value)} required />
        </label>
        <label className="field wide">Password
          <input name="password" type="password" autoComplete="current-password" value={password}
            onChange={(e) => setPassword(e.target.value)} required />
        </label>

        <button className="primary loginbtn" type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <div className="loginfoot">Digital Infrastructure · Workspace</div>
      </form>
    </div>
  );
}

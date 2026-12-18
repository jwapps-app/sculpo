import { useState } from "react";
import { CloudOff, Eye, EyeOff, Settings2 } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { getServerUrl, setOfflineMode, setServerUrl } from "../lib/api";
import { APP_NAME, APP_TAGLINE } from "../constants/branding";
import { useAuth } from "../state/auth";
import { ServerSettings } from "./ServerSettings";

// Full-screen sign-in gate, shown instead of the workspace whenever a backend
// is present and nobody is signed in.
export function SignInGate() {
  const authenticate = useAuth((s) => s.authenticate);
  const status = useAuth((s) => s.status);
  const init = useAuth((s) => s.init);
  const unreachable = status === "unreachable";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [adminSecret, setAdminSecret] = useState("");
  const [mode, setMode] = useState<"login" | "invite" | "admin">("login");
  const [visible, setVisible] = useState(false);
  const changeMode = (next: typeof mode) => {
    setMode(next);
    setNotice(null);
    setVisible(false);
  };
  const [inviteCode, setInviteCode] = useState("");

  const canSubmit = username.trim().length >= 3 && password.length >= 8 && !busy;
  // Say WHY the buttons are disabled instead of leaving them mysteriously gray.
  const hint =
    username.trim().length > 0 && username.trim().length < 3
      ? "Usernames need at least 3 characters."
      : password.length > 0 && password.length < 8
        ? "Passwords need at least 8 characters."
        : null;

  const submit = async (action: "login" | "register") => {
    setBusy(true);
    setNotice(null);
    try {
      await authenticate(action, username.trim(), password, {
        adminSecret: mode === "admin" ? adminSecret.trim() || undefined : undefined,
        inviteCode: mode === "invite" ? inviteCode.trim() || undefined : undefined,
      });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const login = mode === "login";
  const heading = login ? "Sign in" : mode === "invite" ? "Create account" : "Set up admin account";
  return (
    <main className="gate">
      <section className="gate-art">
        <div className="brand">
          <img src="/icon.svg" alt="" />
          {APP_NAME}
        </div>
        <p>{APP_TAGLINE}</p>
      </section>
      <section className="gate-content">
        <ThemeToggle />
        <div className="gate-inner">
          <h1>{heading}</h1>
          <p className="text-neutral-500">
            {login
              ? "Open your projects and continue modeling."
              : mode === "invite"
                ? "Use the username and invite code you received."
                : "Use the admin username configured on your server."}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) void submit(login ? "login" : "register");
            }}
          >
            <label>
              Username
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                required
              />
            </label>
            <div className="relative">
              <label>
                Password
                <input
                  type={visible ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={login ? "current-password" : "new-password"}
                  required
                />
              </label>
              <button
                type="button"
                className="password-toggle"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
            {mode === "invite" && (
              <label>
                Invite code
                <input
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  required
                />
              </label>
            )}
            {mode === "admin" && (
              <label>
                Admin setup secret (if configured)
                <input
                  type="password"
                  value={adminSecret}
                  onChange={(e) => setAdminSecret(e.target.value)}
                  autoComplete="off"
                />
              </label>
            )}
            {hint && <p className="text-sm text-neutral-500">{hint}</p>}
            {notice && (
              <p role="alert" className="text-sm text-red-600">
                {notice}
              </p>
            )}
            {unreachable && (
              <div role="status" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
                Server unavailable. Retrying automatically.{" "}
                <button type="button" className="underline" onClick={() => void init()}>
                  Try now
                </button>
              </div>
            )}
            <button type="submit" className="gate-submit" disabled={!canSubmit}>
              {busy ? "Please wait…" : heading}
            </button>
          </form>
          <p className="text-center text-sm text-neutral-600">
            {login && "Have an invite? "}
            <button
              className="underline underline-offset-4"
              onClick={() => changeMode(login ? "invite" : "login")}
            >
              {login ? "Create account" : "Back to sign in"}
            </button>
          </p>
          <div className="gate-links">
            <button aria-expanded={showServer} onClick={() => setShowServer(!showServer)}>
              <Settings2 size={18} /> Server settings
            </button>
            {showServer ? (
              <ServerSettings onDone={() => setShowServer(false)} />
            ) : (
              <button
                disabled={busy}
                onClick={() => {
                  // Working offline forgets the server. Where one was typed
                  // in by hand (the iPad app), a stray tap should not cost
                  // retyping it.
                  const server = getServerUrl();
                  if (
                    server &&
                    !confirm(`Work offline? This forgets the server address (${server}). You can add it again under Server settings.`)
                  ) {
                    return;
                  }
                  setServerUrl(null);
                  setOfflineMode(true);
                  void init();
                }}
              >
                <CloudOff size={18} /> Work offline
              </button>
            )}
          </div>
          {login && (
            <button
              className="block mx-auto text-xs text-neutral-500 underline underline-offset-4"
              onClick={() => changeMode("admin")}
            >
              Set up admin account
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

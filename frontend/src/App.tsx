import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import TeacherWorkspace from "./TeacherWorkspace";

type Role = "teacher" | "student";
type Account = { email: string; role: Role };
type Session = { account: Account | null };

export default function App() {
  const [account, setAccount] = useState<Account | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const expired = () => {
      setAccount(null);
      setRole(null);
      setError("Your session expired. Sign in again.");
    };
    window.addEventListener("ccp8:session-expired", expired);
    api<Session>("/auth/session")
      .then(({ account }) => { if (active) setAccount(account); })
      .catch(() => { if (active) setError("Could not check your session. Try signing in."); })
      .finally(() => { if (active) setChecking(false); });
    return () => {
      active = false;
      window.removeEventListener("ccp8:session-expired", expired);
    };
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { account } = await api<Session>("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, email: form.get("email"), password: form.get("password") }),
      });
      setAccount(account);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await api<Session>("/auth/logout", { method: "POST" });
      setAccount(null);
      setRole(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-vh-100 bg-light">
      <nav className="navbar navbar-dark bg-primary">
        <div className="container">
          <span className="navbar-brand">AI Answer Evaluator</span>
          {account && (
            <button className="btn btn-sm btn-outline-light" disabled={busy} onClick={signOut}>
              Sign out
            </button>
          )}
        </div>
      </nav>
      {error && <div className="container mt-3"><p role="alert" className="alert alert-danger">{error}</p></div>}
      {checking ? (
        <main className="container py-4"><p role="status">Checking your session…</p></main>
      ) : account?.role === "teacher" ? (
        <TeacherWorkspace />
      ) : account?.role === "student" ? (
        <main className="container py-4">
          <h1>Student workspace</h1>
          <p>Signed in as {account.email}. Student features are coming in a later update.</p>
        </main>
      ) : (
        <main className="container py-5" style={{ maxWidth: 480 }}>
          <section className="card shadow-sm">
            <div className="card-body p-4">
              <h1 className="h3 mb-4">{role === "teacher" ? "Teacher sign-in" : role === "student" ? "Student sign-in" : "Sign in"}</h1>
              {role ? (
                <form key={role} onSubmit={signIn}>
                  <label className="form-label" htmlFor="login-email">Email</label>
                  <input className="form-control mb-3" id="login-email" name="email" type="email" autoComplete="username" required disabled={busy} />
                  <label className="form-label" htmlFor="login-password">Password</label>
                  <input className="form-control mb-4" id="login-password" name="password" type="password" autoComplete="current-password" required maxLength={256} disabled={busy} />
                  <div className="d-flex flex-wrap gap-2">
                    <button className="btn btn-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
                    <button className="btn btn-outline-secondary" type="button" disabled={busy} onClick={() => { setRole(null); setError(""); }}>
                      Change role
                    </button>
                  </div>
                </form>
              ) : (
                <div className="d-grid gap-2">
                  <button className="btn btn-primary" onClick={() => { setRole("teacher"); setError(""); }}>Sign in as teacher</button>
                  <button className="btn btn-outline-primary" onClick={() => { setRole("student"); setError(""); }}>Sign in as student</button>
                </div>
              )}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}

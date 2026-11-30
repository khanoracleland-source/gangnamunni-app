"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Icon from "./Icon";
import LangSelect from "./LangSelect";
import ResetFlow from "./ResetFlow";
import { isSignedIn, signIn } from "@/lib/auth";
import { BASE_PATH, NEST_RESET_ON } from "@/lib/config";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

/** The panel's own sign-in: login id and password, nothing else. */
export default function LoginPage({ next, justSignedOut, skipAuto }: { next: string; justSignedOut: boolean; skipAuto: boolean }) {
  const t = useT();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"login" | "reset">("login");
  const [checking, setChecking] = useState(!skipAuto);
  const [error, setError] = useState<{ key: MessageKey; minutes?: number } | null>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  // Somebody who is signed in already goes straight on; the form is shown while the answer is awaited only if it is slow.
  useEffect(() => {
    if (skipAuto) return;
    const ac = new AbortController();
    isSignedIn(ac.signal).then((yes) => {
      if (ac.signal.aborted) return;
      if (yes) window.location.replace(next);
      else setChecking(false);
    });
    return () => ac.abort();
  }, [skipAuto, next]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const login = username.trim();
    if (login === "" || password === "") {
      setError({ key: login === "" ? "login.err.needId" : "login.err.needPassword" });
      (login === "" ? userRef : passRef).current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const r = await signIn(login, password);
    if (r.ok) {
      window.location.assign(next);
      return;
    }
    setBusy(false);
    if (r.reason === "invalid") {
      setError({ key: "login.err.invalid" });
      setPassword("");
      passRef.current?.focus();
    } else if (r.reason === "blocked") {
      setError({ key: "login.err.blocked", minutes: Math.max(1, Math.ceil(r.retryAfter / 60)) });
    } else {
      setError({ key: r.reason === "role" ? "login.err.role" : r.reason === "network" ? "login.err.network" : "login.err.unavailable" });
    }
  }

  return (
    <main className="login">
      <div className="login__lang"><LangSelect /></div>
      <section className="login__card" aria-labelledby="login-title" aria-busy={checking || busy}>
        <div className="login__logo">
          {/* eslint-disable-next-line @next/next/no-img-element -- fixed 56px static file, no optimizer needed */}
          <img src={`${BASE_PATH}/seoul_beauty_logo.png`} width={56} height={56} alt="서울미녀" />
        </div>
        {view === "reset" ? <ResetFlow initialId={username.trim()} onBack={() => { setView("login"); setError(null); }} /> : (<>
        <div className="login__brand">
          <h1 id="login-title">{t("login.title")}</h1>
          <p>{justSignedOut ? t("login.signedOut") : t("login.subtitle")}</p>
        </div>
        <form className="login__form" onSubmit={submit} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="login-id">{t("login.id")}</label>
            <input
              id="login-id"
              ref={userRef}
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              disabled={busy}
              aria-invalid={error?.key === "login.err.needId" ? true : undefined}
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="login-pw">{t("login.password")}</label>
            <div className="login__pw">
              <input
                id="login-pw"
                ref={passRef}
                className="input"
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                disabled={busy}
                aria-invalid={error?.key === "login.err.needPassword" || error?.key === "login.err.invalid" ? true : undefined}
              />
              <button
                type="button"
                className="ibtn login__eye"
                onClick={() => setShow((v) => !v)}
                aria-pressed={show}
                aria-label={show ? t("login.hide") : t("login.show")}
                title={show ? t("login.hide") : t("login.show")}
                disabled={busy}
              >
                <Icon name={show ? "eyeOff" : "eye"} />
              </button>
            </div>
          </div>
          <div className="login__msg" role="alert">
            {error ? <p className="login__err">{t(error.key, { min: error.minutes ?? 0 })}</p> : null}
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? t("login.busy") : t("login.submit")}
          </button>
          {NEST_RESET_ON ? <div className="login__links"><button type="button" className="login__link" onClick={() => setView("reset")} disabled={busy}>{t("login.forgot")}</button></div> : null}
        </form>
        </>)}
      </section>
    </main>
  );
}

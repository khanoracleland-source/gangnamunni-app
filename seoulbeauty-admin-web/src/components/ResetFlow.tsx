"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Icon from "./Icon";
import { resetConfirm, resetRequest, resetVerify, type ResetFail } from "@/lib/auth";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

type Step = "id" | "code" | "password" | "done";
const MIN_PASSWORD = 8;
const MAX_PASSWORD_BYTES = 72;
const RESEND_SECONDS = 60;

const FAIL_KEY: Record<ResetFail | "code" | "ticket" | "password", MessageKey> = {
  invalid: "reset.err.invalid",
  blocked: "reset.err.blocked",
  unavailable: "reset.err.unavailable",
  network: "login.err.network",
  code: "reset.err.code",
  ticket: "reset.err.ticket",
  password: "reset.err.passwordRule",
};

/** Forgotten password: ID -> code from the e-mail -> new password. The server answers "sent" whether or not the account exists, and so does this page. */
export default function ResetFlow({ onBack, initialId }: { onBack: () => void; initialId: string }) {
  const t = useT();
  const [step, setStep] = useState<Step>("id");
  const [username, setUsername] = useState(initialId);
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [wait, setWait] = useState(0);
  const first = useRef<HTMLInputElement>(null);

  // Moves the focus to the first field of every step.
  useEffect(() => { first.current?.focus(); }, [step]);
  // Seconds until a new code may be asked for.
  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    const login = username.trim();
    if (login === "") { setError("login.err.needId"); first.current?.focus(); return; }
    setBusy(true); setError(null);
    const r = await resetRequest(login);
    setBusy(false);
    if (!r.ok) { setError(FAIL_KEY[r.reason]); return; }
    setCode(""); setWait(RESEND_SECONDS); setStep("code");
  }

  async function checkCode(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code.replace(/\s+/g, ""))) { setError("reset.err.codeFormat"); first.current?.focus(); return; }
    setBusy(true); setError(null);
    const r = await resetVerify(username.trim(), code.replace(/\s+/g, ""));
    setBusy(false);
    if (!r.ok) { setError(FAIL_KEY[r.reason]); if (r.reason === "code") setCode(""); return; }
    setTicket(r.ticket); setPassword(""); setAgain(""); setStep("password");
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < MIN_PASSWORD || new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) { setError("reset.err.passwordRule"); first.current?.focus(); return; }
    if (password !== again) { setError("reset.err.mismatch"); return; }
    setBusy(true); setError(null);
    const r = await resetConfirm(ticket, password);
    setBusy(false);
    if (!r.ok) {
      setError(FAIL_KEY[r.reason]);
      // the ticket is gone (expired or used): a new code is needed
      if (r.reason === "ticket") { setTicket(""); setStep("id"); }
      return;
    }
    setPassword(""); setAgain(""); setTicket(""); setStep("done");
  }

  const err = error ? <div className="login__msg" role="alert"><p className="login__err">{t(error)}</p></div> : <div className="login__msg" role="alert" />;
  const back = <button type="button" className="login__link" onClick={onBack} disabled={busy}>{t("reset.back")}</button>;

  if (step === "done") {
    return (
      <>
        <div className="login__brand"><h1>{t("reset.done.title")}</h1><p>{t("reset.done.body")}</p></div>
        <button type="button" className="btn btn--primary login__full" onClick={onBack}>{t("reset.done.action")}</button>
      </>
    );
  }

  if (step === "password") {
    return (
      <>
        <div className="login__brand"><h1>{t("reset.password.title")}</h1><p>{t("reset.password.sub", { min: MIN_PASSWORD })}</p></div>
        <form className="login__form" onSubmit={savePassword} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="reset-pw">{t("reset.password.new")}</label>
            <div className="login__pw">
              <input id="reset-pw" ref={first} className="input" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" disabled={busy} />
              <button type="button" className="ibtn login__eye" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={show ? t("login.hide") : t("login.show")} title={show ? t("login.hide") : t("login.show")} disabled={busy}>
                <Icon name={show ? "eyeOff" : "eye"} />
              </button>
            </div>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="reset-pw2">{t("reset.password.again")}</label>
            <input id="reset-pw2" className="input" type={show ? "text" : "password"} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" disabled={busy} />
          </div>
          {err}
          <button type="submit" className="btn btn--primary login__full" disabled={busy}>{busy ? t("reset.busy") : t("reset.password.save")}</button>
        </form>
      </>
    );
  }

  if (step === "code") {
    return (
      <>
        <div className="login__brand"><h1>{t("reset.code.title")}</h1><p>{t("reset.code.sub")}</p></div>
        <form className="login__form" onSubmit={checkCode} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="reset-code">{t("reset.code.label")}</label>
            <input id="reset-code" ref={first} className="input login__code" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, "").slice(0, 7))} inputMode="numeric" autoComplete="one-time-code" maxLength={7} disabled={busy} aria-invalid={error === "reset.err.code" || error === "reset.err.codeFormat" ? true : undefined} />
          </div>
          {err}
          <button type="submit" className="btn btn--primary login__full" disabled={busy}>{busy ? t("reset.busy") : t("reset.code.submit")}</button>
          <div className="login__links">
            <button type="button" className="login__link" onClick={() => void sendCode()} disabled={busy || wait > 0}>{wait > 0 ? t("reset.code.resendIn", { sec: wait }) : t("reset.code.resend")}</button>
            {back}
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <div className="login__brand"><h1>{t("reset.id.title")}</h1><p>{t("reset.id.sub")}</p></div>
      <form className="login__form" onSubmit={sendCode} noValidate>
        <div className="field">
          <label className="field__label" htmlFor="reset-id">{t("login.id")}</label>
          <input id="reset-id" ref={first} className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} disabled={busy} aria-invalid={error === "login.err.needId" ? true : undefined} />
        </div>
        {err}
        <button type="submit" className="btn btn--primary login__full" disabled={busy}>{busy ? t("reset.busy") : t("reset.id.submit")}</button>
        <div className="login__links">{back}</div>
      </form>
    </>
  );
}

"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Notice } from "../hospitals/parts";
import { showUnitToast } from "../treatment-units/UnitToast";
import {
  BASIC_NUMBERS, BASIC_SWITCHES, HOLIDAYS_MAX, LOTS_SWITCHES, V2_GROUPS, V2_NUMBERS, V2_SWITCHES,
  fetchPointsSettings, holidaysValid, percentValid, savePointsSettings, settingsErrorKey, wholeValid, type PointSettings,
} from "@/lib/points";
import { PHP_ADMIN_URL } from "@/lib/config";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

const label = (key: string): MessageKey => `pt.set.f.${key}` as MessageKey;
type Form = { sw: Record<string, boolean>; num: Record<string, string>; holidays: string };

function formOf(s: PointSettings, scope: "basic" | "v2"): Form {
  const src = scope === "basic" ? s.basic : s.v2;
  const sw: Record<string, boolean> = {};
  const num: Record<string, string> = {};
  for (const k of scope === "basic" ? BASIC_SWITCHES : V2_SWITCHES) sw[k] = src[k] === true;
  for (const k of scope === "basic" ? [...BASIC_NUMBERS, "booking_percent"] : V2_NUMBERS) num[k] = String(src[k] ?? "");
  return { sw, num, holidays: typeof src.v2_holidays === "string" ? src.v2_holidays : "" };
}

/** The two settings cards. `canWrite` is false while the server's write switch is off: everything is then shown but locked. */
export default function SettingsPanel({ canWrite }: { canWrite: boolean }) {
  const t = useT();
  const [data, setData] = useState<PointSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    void fetchPointsSettings(c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (res.ok) { setData(res.data); setFailed(false); }
      else if (res.status === 401) window.location.assign(PHP_ADMIN_URL);
      else setFailed(true);
    });
    return () => c.abort();
  }, [retry]);

  if (!data) {
    return failed ? (
      <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setRetry((n) => n + 1)}>{t("state.retry")}</button>}>{t("pt.set.err.load")}</Notice>
    ) : (
      <div className="pt-skel" role="status" aria-busy="true" aria-label={t("pt.loading")}><span className="pt-skel__row" aria-hidden="true" /><span className="pt-skel__row" aria-hidden="true" /><span className="pt-skel__row" aria-hidden="true" /></div>
    );
  }
  return (
    <div className="pt-settings">
      {canWrite ? null : <Notice>{t("pt.set.readonly")}</Notice>}
      <SettingsCard scope="basic" data={data} canWrite={canWrite} onSaved={setData} />
      <SettingsCard scope="v2" data={data} canWrite={canWrite && data.v2Schema} onSaved={setData} />
    </div>
  );
}

function Switch({ id, on, locked, disabled, onChange, children }: { id: string; on: boolean; locked?: boolean; disabled: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <div className="pt-sw">
      <span id={id} className="pt-sw__l">{children}</span>
      <button type="button" role="switch" className="switch" aria-labelledby={id} aria-checked={on} aria-disabled={disabled || locked || undefined} onClick={() => { if (!disabled && !locked) onChange(!on); }}>
        <span className="switch__thumb" aria-hidden="true" />
      </button>
    </div>
  );
}

function SettingsCard({ scope, data, canWrite, onSaved }: { scope: "basic" | "v2"; data: PointSettings; canWrite: boolean; onSaved: (s: PointSettings) => void }) {
  const t = useT();
  const uid = useId();
  const [form, setForm] = useState<Form>(() => formOf(data, scope));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string[]>([]);
  const v2 = scope === "v2";
  const switches = v2 ? V2_SWITCHES : BASIC_SWITCHES;
  const numberKeys = v2 ? V2_NUMBERS : [...BASIC_NUMBERS, "booking_percent"];
  const lockLots = v2 && !data.lotsReady;

  const invalid = (): string[] => {
    const list = numberKeys.filter((k) => !(k === "booking_percent" ? percentValid : wholeValid)(form.num[k] ?? ""));
    if (v2 && !holidaysValid(form.holidays)) list.push("v2_holidays");
    return list;
  };
  const wrong = new Set(bad);
  const setNum = (k: string, v: string) => { setForm((f) => ({ ...f, num: { ...f.num, [k]: v } })); if (bad.length) setBad((b) => b.filter((x) => x !== k)); };

  const save = async () => {
    if (busy || !canWrite) return;
    const list = invalid();
    if (list.length) { setBad(list); setError(t("pt.set.err.invalid")); return; }
    setBusy(true);
    setError(null);
    setBad([]);
    const body: Record<string, unknown> = {};
    for (const k of switches) body[k] = lockLots && LOTS_SWITCHES.includes(k) ? false : form.sw[k] === true;
    for (const k of numberKeys) body[k] = Number(form.num[k].trim());
    if (v2) body.v2_holidays = form.holidays.trim();
    const res = await savePointsSettings(scope, body);
    if (!res.ok && res.status === 401) { window.location.assign(PHP_ADMIN_URL); return; }
    setBusy(false);
    if (res.ok) {
      onSaved(res.data);
      setForm(formOf(res.data, scope));
      showUnitToast({ tone: "ok", message: t("pt.set.saved"), closeLabel: t("mb.d.close") });
      return;
    }
    setBad(Object.keys(res.fields));
    setError(t(settingsErrorKey(res)));
  };

  const disabled = busy || !canWrite;
  const field = (k: string, hint?: string) => (
    <label className="mb-fld pt-set-fld" key={k}>
      <span className="mb-fld__l">{t(label(k))}</span>
      <input
        className="input pt-num"
        type="text"
        inputMode={k === "booking_percent" ? "decimal" : "numeric"}
        autoComplete="off"
        maxLength={k === "booking_percent" ? 5 : 9}
        value={form.num[k] ?? ""}
        onChange={(e) => setNum(k, e.target.value)}
        disabled={disabled}
        aria-invalid={wrong.has(k) || undefined}
      />
      {hint ? <span className="mb-fld__h">{hint}</span> : null}
    </label>
  );

  return (
    <section className="card pt-set" aria-labelledby={`${uid}-h`}>
      <header className="pt-set__head">
        <h2 id={`${uid}-h`}>{t(v2 ? "pt.set.v2.title" : "pt.set.basic.title")}</h2>
        <p className="muted">{t(v2 ? "pt.set.v2.desc" : "pt.set.basic.desc")}</p>
      </header>
      {v2 && !data.v2Schema ? <Notice tone="warn" icon="alert">{t("pt.set.v2.notReady")}</Notice> : null}
      <div className="pt-sws">
        {switches.map((k) => {
          const locked = lockLots && LOTS_SWITCHES.includes(k);
          return (
            <Switch key={k} id={`${uid}-${k}`} on={locked ? false : form.sw[k] === true} locked={locked} disabled={disabled} onChange={(v) => setForm((f) => ({ ...f, sw: { ...f.sw, [k]: v } }))}>
              {t(label(k))}
              {locked ? <span className="mb-fld__h">{t("pt.set.v2.lotsLocked")}</span> : null}
            </Switch>
          );
        })}
      </div>
      {v2 ? (
        V2_GROUPS.map((g) => (
          <fieldset className="pt-grp" key={g.id}>
            <legend>{t(`pt.set.g.${g.id}` as MessageKey)}</legend>
            <div className="pt-grid">{g.keys.map((k) => field(k, k === "v2_expire_days" ? t("pt.set.zeroHint") : undefined))}</div>
          </fieldset>
        ))
      ) : (
        <div className="pt-grid">{numberKeys.map((k) => field(k, k === "expire_days" ? t("pt.set.zeroHint") : undefined))}</div>
      )}
      {v2 ? (
        <label className="mb-fld">
          <span className="mb-fld__l">{t("pt.set.holidays")}</span>
          <input className="input" type="text" autoComplete="off" spellCheck={false} maxLength={HOLIDAYS_MAX} value={form.holidays} placeholder="2026-12-25,2027-01-01" onChange={(e) => { setForm((f) => ({ ...f, holidays: e.target.value })); setBad((b) => b.filter((x) => x !== "v2_holidays")); }} disabled={disabled} aria-invalid={wrong.has("v2_holidays") || undefined} />
          <span className="mb-fld__h">{t("pt.set.holidaysHint")}</span>
        </label>
      ) : null}
      {error ? <div className="dialog__err" role="alert"><Notice tone="warn" icon="alert">{error}</Notice></div> : null}
      {canWrite ? (
        <div className="pt-set__foot">
          <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={busy} aria-busy={busy}>{busy ? t("cs.a.working") : t("pt.set.save")}</button>
        </div>
      ) : null}
    </section>
  );
}

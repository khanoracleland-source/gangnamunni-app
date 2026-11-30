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
const BASIC_NUM_KEYS: string[] = [...BASIC_NUMBERS, "booking_percent"];

function formOf(s: PointSettings, scope: "basic" | "v2"): Form {
  const src = scope === "basic" ? s.basic : s.v2;
  const sw: Record<string, boolean> = {};
  const num: Record<string, string> = {};
  for (const k of scope === "basic" ? BASIC_SWITCHES : V2_SWITCHES) sw[k] = src[k] === true;
  for (const k of scope === "basic" ? BASIC_NUM_KEYS : V2_NUMBERS) num[k] = String(src[k] ?? "");
  return { sw, num, holidays: typeof src.v2_holidays === "string" ? src.v2_holidays : "" };
}

/** One settings form: the basic rules first, the v2 policy below it, one save button. `canWrite` is false while the server's write switch is off. */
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
      <SettingsForm data={data} canWrite={canWrite} onSaved={setData} />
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

function SettingsForm({ data, canWrite, onSaved }: { data: PointSettings; canWrite: boolean; onSaved: (s: PointSettings) => void }) {
  const t = useT();
  const uid = useId();
  const [basic, setBasic] = useState<Form>(() => formOf(data, "basic"));
  const [v2, setV2] = useState<Form>(() => formOf(data, "v2"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string[]>([]);
  const v2Open = canWrite && data.v2Schema;
  const lockLots = !data.lotsReady;
  const wrong = new Set(bad);
  const disabled = busy || !canWrite;
  const clear = (k: string) => { if (bad.length) setBad((b) => b.filter((x) => x !== k)); };

  const invalid = (): string[] => {
    const list = BASIC_NUM_KEYS.filter((k) => !(k === "booking_percent" ? percentValid : wholeValid)(basic.num[k] ?? ""));
    if (v2Open) {
      list.push(...V2_NUMBERS.filter((k) => !wholeValid(v2.num[k] ?? "")));
      if (!holidaysValid(v2.holidays)) list.push("v2_holidays");
    }
    return list;
  };

  const save = async () => {
    if (busy || !canWrite) return;
    const list = invalid();
    if (list.length) { setBad(list); setError(t("pt.set.err.invalid")); return; }
    setBusy(true);
    setError(null);
    setBad([]);
    const basicBody: Record<string, unknown> = {};
    for (const k of BASIC_SWITCHES) basicBody[k] = basic.sw[k] === true;
    for (const k of BASIC_NUM_KEYS) basicBody[k] = Number(basic.num[k].trim());
    const first = await savePointsSettings("basic", basicBody);
    if (!first.ok && first.status === 401) { window.location.assign(PHP_ADMIN_URL); return; }
    if (!first.ok) {
      setBusy(false);
      setBad(Object.keys(first.fields));
      setError(t(settingsErrorKey(first)));
      return;
    }
    let latest = first.data;
    if (v2Open) {
      const v2Body: Record<string, unknown> = {};
      for (const k of V2_SWITCHES) v2Body[k] = lockLots && LOTS_SWITCHES.includes(k) ? false : v2.sw[k] === true;
      for (const k of V2_NUMBERS) v2Body[k] = Number(v2.num[k].trim());
      v2Body.v2_holidays = v2.holidays.trim();
      const second = await savePointsSettings("v2", v2Body);
      if (!second.ok && second.status === 401) { window.location.assign(PHP_ADMIN_URL); return; }
      if (!second.ok) {
        // The basic part is already stored; keep what was typed in the v2 part.
        setBusy(false);
        setBasic(formOf(latest, "basic"));
        setBad(Object.keys(second.fields));
        setError(t(settingsErrorKey(second)));
        return;
      }
      latest = second.data;
    }
    setBusy(false);
    onSaved(latest);
    setBasic(formOf(latest, "basic"));
    if (v2Open) setV2(formOf(latest, "v2"));
    showUnitToast({ tone: "ok", message: t("pt.set.saved"), closeLabel: t("mb.d.close") });
  };

  const field = (form: Form, setForm: (f: Form) => void, k: string, hint?: string) => (
    <label className="mb-fld pt-set-fld" key={k}>
      <span className="mb-fld__l">{t(label(k))}</span>
      <input
        className="input pt-num"
        type="text"
        inputMode={k === "booking_percent" ? "decimal" : "numeric"}
        autoComplete="off"
        maxLength={k === "booking_percent" ? 5 : 9}
        value={form.num[k] ?? ""}
        onChange={(e) => { setForm({ ...form, num: { ...form.num, [k]: e.target.value } }); clear(k); }}
        disabled={k.startsWith("v2_") ? disabled || !v2Open : disabled}
        aria-invalid={wrong.has(k) || undefined}
      />
      {hint ? <span className="mb-fld__h">{hint}</span> : null}
    </label>
  );

  return (
    <section className="card pt-set" aria-label={t("pt.tab.settings")}>
      <div className="pt-sec">
        <header className="pt-set__head">
          <h2 id={`${uid}-b`}>{t("pt.set.basic.title")}</h2>
          <p className="muted">{t("pt.set.basic.desc")}</p>
        </header>
        <div className="pt-sws">
          {BASIC_SWITCHES.map((k) => (
            <Switch key={k} id={`${uid}-${k}`} on={basic.sw[k] === true} disabled={disabled} onChange={(v) => setBasic({ ...basic, sw: { ...basic.sw, [k]: v } })}>{t(label(k))}</Switch>
          ))}
        </div>
        <div className="pt-grid">{BASIC_NUM_KEYS.map((k) => field(basic, setBasic, k, k === "expire_days" ? t("pt.set.zeroHint") : undefined))}</div>
      </div>

      <div className="pt-sec pt-sec--v2">
        <header className="pt-set__head">
          <h2 id={`${uid}-v`}>{t("pt.set.v2.title")}</h2>
          <p className="muted">{t("pt.set.v2.desc")}</p>
        </header>
        {data.v2Schema ? null : <Notice tone="warn" icon="alert">{t("pt.set.v2.notReady")}</Notice>}
        <div className="pt-sws">
          {V2_SWITCHES.map((k) => {
            const locked = lockLots && LOTS_SWITCHES.includes(k);
            return (
              <Switch key={k} id={`${uid}-${k}`} on={locked ? false : v2.sw[k] === true} locked={locked || !data.v2Schema} disabled={disabled} onChange={(v) => setV2({ ...v2, sw: { ...v2.sw, [k]: v } })}>
                {t(label(k))}
                {locked ? <span className="mb-fld__h">{t("pt.set.v2.lotsLocked")}</span> : null}
              </Switch>
            );
          })}
        </div>
        {V2_GROUPS.map((g) => (
          <fieldset className="pt-grp" key={g.id}>
            <legend>{t(`pt.set.g.${g.id}` as MessageKey)}</legend>
            <div className="pt-grid">{g.keys.map((k) => field(v2, setV2, k, k === "v2_expire_days" ? t("pt.set.zeroHint") : undefined))}</div>
          </fieldset>
        ))}
        <label className="mb-fld">
          <span className="mb-fld__l">{t("pt.set.holidays")}</span>
          <input className="input" type="text" autoComplete="off" spellCheck={false} maxLength={HOLIDAYS_MAX} value={v2.holidays} placeholder="2026-12-25,2027-01-01" onChange={(e) => { setV2({ ...v2, holidays: e.target.value }); clear("v2_holidays"); }} disabled={disabled || !v2Open} aria-invalid={wrong.has("v2_holidays") || undefined} />
          <span className="mb-fld__h">{t("pt.set.holidaysHint")}</span>
        </label>
      </div>

      {error ? <div className="dialog__err" role="alert"><Notice tone="warn" icon="alert">{error}</Notice></div> : null}
      {canWrite ? (
        <div className="pt-set__foot">
          <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={busy} aria-busy={busy}>{busy ? t("cs.a.working") : t("pt.set.save")}</button>
        </div>
      ) : null}
    </section>
  );
}

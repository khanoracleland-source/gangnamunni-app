"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Icon from "../Icon";
import { Pill } from "./parts";
import {
  PACKAGE_DESCRIPTION_MAX,
  PACKAGE_NAME_MAX,
  PACKAGE_TREATMENT_LIMIT,
  cheapestOption,
  createHospitalPackage,
  discountText,
  draftDiscount,
  draftProblems,
  draftTotal,
  optionLabel,
  packageFailure,
  parsePriceText,
  pickedOption,
  updateHospitalPackage,
  type DraftPick,
  type DraftProblem,
  type HospitalPackage,
  type PackageCandidate,
  type PackageOption,
  type PackageSet,
} from "@/lib/hospitalPackages";
import { formatNumber } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

type Props = {
  hospitalId: number;
  /** The package being changed; null = a new one. */
  editing: HospitalPackage | null;
  set: PackageSet;
  /** The server accepted the change: the answer is the fresh list. */
  onSaved: (set: PackageSet) => void;
  /** A refusal says the list on screen is out of date. */
  onRefresh: () => void;
  onClose: () => void;
  onUnauthorized: () => void;
};

/** A line of the treatment list: a treatment of the hospital, or one the package still holds that the hospital no longer offers. */
type Row = PackageCandidate & { offered: boolean };

const PROBLEM_KEYS: Record<DraftProblem, MessageKey> = {
  name: "h.e.pk.dlg.err.name",
  nameLong: "h.e.pk.dlg.err.nameLong",
  descriptionLong: "h.e.pk.dlg.err.descriptionLong",
  price: "h.e.pk.dlg.err.price",
  aboveTotal: "h.e.pk.dlg.err.aboveTotal",
  noTreatments: "h.e.pk.dlg.err.noTreatments",
  tooMany: "h.e.pk.dlg.err.tooMany",
  unpriced: "h.e.pk.dlg.err.unpriced",
  unassigned: "h.e.pk.dlg.err.unassigned",
};

/** The typed price is the stored one. */
const price0 = (p: HospitalPackage, text: string): boolean => parsePriceText(text) === p.packagePrice;

const samePicks = (a: readonly DraftPick[], b: readonly DraftPick[]): boolean =>
  a.length === b.length && a.every((p, i) => p.treatmentId === b[i].treatmentId && p.key === b[i].key);

/**
 * The window to add or change one package: name, description, the treatments with the price option of each, the
 * package price. The total and the discount follow the picks as they change; a price above the total cannot be saved.
 * Native <dialog>: Esc, focus trap and the return of focus come with it. Typed values are never lost to a click on the backdrop.
 */
export default function PackageDialog({ hospitalId, editing, set, onSaved, onRefresh, onClose, onUnauthorized }: Props) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const idBase = useId();

  const byId = useMemo(() => new Map(set.available.filter((c) => c.priced).map((c) => [c.id, c] as const)), [set.available]);
  const rows: Row[] = useMemo(() => {
    const out: Row[] = set.available.map((c) => ({ ...c, offered: true }));
    // what the package still holds but the hospital no longer offers: shown so it can be unticked
    for (const tr of editing?.treatments ?? []) {
      if (!out.some((r) => r.id === tr.treatmentId)) out.push({ id: tr.treatmentId, name: tr.name, categoryName: tr.categoryName, options: [], priced: false, defaultKey: null, defaultPrice: 0, offered: false });
    }
    return out;
  }, [set.available, editing]);

  const initialPicks = useMemo<DraftPick[]>(
    () =>
      (editing?.treatments ?? []).map((tr) => {
        const c = byId.get(tr.treatmentId);
        const key = tr.pickedKey && c?.options.some((o) => o.key === tr.pickedKey) ? tr.pickedKey : null;
        return { treatmentId: tr.treatmentId, key };
      }),
    [editing, byId],
  );

  const [name, setName] = useState(editing?.name ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [priceText, setPriceText] = useState(editing ? formatNumber(editing.packagePrice) : "");
  const [picks, setPicks] = useState<DraftPick[]>(initialPicks);
  const [touchedName, setTouchedName] = useState(false);
  const [touchedPicks, setTouchedPicks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MessageKey | null>(null);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  // a change of name or description alone is never held up by prices that moved (the server leaves the stored total alone then, too)
  const textOnly = editing !== null && price0(editing, priceText) && samePicks(picks, initialPicks);
  const problems = draftProblems({ name, description, priceText, picks }, byId).filter((p) => !(textOnly && (p === "aboveTotal" || p === "unpriced" || p === "unassigned")));
  const { total } = draftTotal(picks, byId);
  const price = parsePriceText(priceText);
  const discount = draftDiscount(total, priceText);
  const has = (p: DraftProblem) => problems.includes(p);
  const canSave = problems.length === 0 && !busy;

  const toggle = (id: number) => {
    setTouchedPicks(true);
    setPicks((prev) => (prev.some((p) => p.treatmentId === id) ? prev.filter((p) => p.treatmentId !== id) : [...prev, { treatmentId: id, key: null }]));
  };
  const setKey = (id: number, key: string | null) => setPicks((prev) => prev.map((p) => (p.treatmentId === id ? { ...p, key } : p)));

  const won = (n: number) => t("h.e.pk.won", { n: formatNumber(n) });
  const optionText = (o: PackageOption, cheapest: boolean) =>
    `${optionLabel(o) || t("h.e.pk.dlg.basePrice")} — ${won(o.effectivePrice)}${cheapest ? ` (${t("h.e.pk.dlg.cheapest")})` : ""}`;

  const submit = async () => {
    if (!canSave || price === null) return;
    setBusy(true);
    setFailure(null);
    const body = { name: name.trim(), description: description.trim(), price, treatments: picks.map((p) => (p.key ? { treatmentId: p.treatmentId, optionKey: p.key } : { treatmentId: p.treatmentId })) };
    let res;
    if (!editing) res = await createHospitalPackage(hospitalId, body);
    else {
      // only what changed is sent: a rename is never held up by prices that moved since the package was made
      const fields: Parameters<typeof updateHospitalPackage>[2] = {};
      if (body.name !== editing.name) fields.name = body.name;
      if (body.description !== editing.description) fields.description = body.description;
      if (body.price !== editing.packagePrice) fields.price = body.price;
      if (!samePicks(picks, initialPicks)) fields.treatments = body.treatments;
      if (Object.keys(fields).length === 0) {
        setBusy(false);
        onClose();
        return;
      }
      res = await updateHospitalPackage(hospitalId, editing.id, fields);
    }
    setBusy(false);
    if (res.ok) {
      onSaved(res.data);
      return;
    }
    if (res.status === 401) {
      onUnauthorized();
      return;
    }
    const f = packageFailure(res);
    if (f.refresh) onRefresh();
    setFailure(f.key);
  };

  const nameError = touchedName && (has("name") || has("nameLong")) ? t(PROBLEM_KEYS[has("name") ? "name" : "nameLong"]) : null;
  const descError = has("descriptionLong") ? t(PROBLEM_KEYS.descriptionLong) : null;
  const priceError =
    priceText.trim() === "" ? null : has("price") ? t(PROBLEM_KEYS.price) : has("aboveTotal") ? t(PROBLEM_KEYS.aboveTotal, { total: formatNumber(total) }) : null;
  const pickError = has("unassigned")
    ? t(PROBLEM_KEYS.unassigned)
    : has("unpriced")
      ? t(PROBLEM_KEYS.unpriced)
      : has("tooMany")
        ? t(PROBLEM_KEYS.tooMany, { max: PACKAGE_TREATMENT_LIMIT })
        : touchedPicks && has("noTreatments")
          ? t(PROBLEM_KEYS.noTreatments)
          : null;

  return (
    <dialog
      ref={ref}
      className="dialog pkg-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={() => {
        // a close caused by React re-running the effect (dev) leaves the window open again at once: only a real close counts
        if (!ref.current?.open) onCloseRef.current();
      }}
    >
      <div className="pkg-dialog__box">
        <div className="pkg-dialog__head">
          <h2 id={titleId} className="pkg-dialog__title">{editing ? t("h.e.pk.dlg.titleEdit") : t("h.e.pk.dlg.titleNew")}</h2>
          <button type="button" className="ibtn pkg-dialog__x" onClick={onClose} disabled={busy} aria-label={t("h.e.pk.close")} title={t("h.e.pk.close")}>
            <Icon name="close" />
          </button>
        </div>
        <div className="pkg-dialog__body">
          <div className="pkg-dialog__field">
            <label htmlFor={`${idBase}-name`} className="pkg-dialog__label">
              <span>{t("h.e.pk.dlg.name")}</span>
              <span className="pkg-dialog__count">{t("h.e.pk.dlg.count", { n: Array.from(name).length, max: PACKAGE_NAME_MAX })}</span>
            </label>
            <input
              id={`${idBase}-name`}
              className={nameError ? "input input--err" : "input"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setTouchedName(true)}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? `${idBase}-name-e` : undefined}
              autoComplete="off"
              data-autofocus=""
            />
            {nameError ? <p id={`${idBase}-name-e`} className="pkg-dialog__err">{nameError}</p> : null}
          </div>
          <div className="pkg-dialog__field">
            <label htmlFor={`${idBase}-desc`} className="pkg-dialog__label">
              <span>{t("h.e.pk.dlg.desc")}</span>
              <span className="pkg-dialog__count">{t("h.e.pk.dlg.count", { n: Array.from(description).length, max: PACKAGE_DESCRIPTION_MAX })}</span>
            </label>
            <textarea
              id={`${idBase}-desc`}
              className={descError ? "input input--err pkg-dialog__ta" : "input pkg-dialog__ta"}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              aria-invalid={descError ? true : undefined}
              aria-describedby={descError ? `${idBase}-desc-e` : undefined}
            />
            {descError ? <p id={`${idBase}-desc-e`} className="pkg-dialog__err">{descError}</p> : null}
          </div>
          <fieldset className="pkg-dialog__field pkg-dialog__set" aria-describedby={`${idBase}-tr-h`}>
            <legend className="pkg-dialog__label">{t("h.e.pk.dlg.treatments")}</legend>
            <p id={`${idBase}-tr-h`} className="field__hint">{t("h.e.pk.dlg.treatmentsHint")}</p>
            {rows.length === 0 ? <p className="field__hint">{t("h.e.pk.dlg.noCandidates")}</p> : null}
            <ul className="pkg-dialog__list">
              {rows.map((r) => {
                const pick = picks.find((p) => p.treatmentId === r.id);
                const checked = pick !== undefined;
                const blocked = !r.priced || !r.offered;
                const cheapest = cheapestOption(r.options);
                const current = pick ? pickedOption(r, pick.key) : null;
                const changed = editing?.treatments.find((tr) => tr.treatmentId === r.id)?.optionChanged === true && pick?.key === null && r.offered;
                return (
                  <li key={r.id} className="pkg-dialog__tx">
                    <label className="pkg-dialog__ck">
                      <input type="checkbox" checked={checked} disabled={busy || (blocked && !checked)} onChange={() => toggle(r.id)} />
                      <span className="pkg-dialog__tn">
                        {r.name}
                        {!r.offered ? <Pill tone="err">{t("h.e.pk.badge.unassigned")}</Pill> : null}
                        {r.offered && !r.priced ? <Pill tone="plain">{t("h.e.pk.dlg.noPriceBlocked")}</Pill> : null}
                      </span>
                    </label>
                    {checked && r.offered && r.priced ? (
                      <div className="pkg-dialog__opt">
                        <select
                          className="input pkg-dialog__sel"
                          aria-label={`${r.name} — ${t("h.e.pk.dlg.option")}`}
                          value={current?.key ?? ""}
                          disabled={busy || r.options.length < 2}
                          title={current ? optionText(current, current === cheapest) : undefined}
                          onChange={(e) => setKey(r.id, e.target.value === "" ? null : e.target.value)}
                        >
                          {r.options.map((o) => (
                            <option key={o.key} value={o.key}>{optionText(o, o === cheapest)}</option>
                          ))}
                        </select>
                        {changed ? <p className="pkg-dialog__err">{t("h.e.pk.dlg.optionChangedHint")}</p> : null}
                      </div>
                    ) : null}
                    {checked && !r.offered ? <p className="pkg-dialog__err pkg-dialog__tx-note">{t("h.e.pk.dlg.unassignedHint")}</p> : null}
                  </li>
                );
              })}
            </ul>
            {pickError ? <p className="pkg-dialog__err" role="alert">{pickError}</p> : null}
          </fieldset>
        </div>
        <div className="pkg-dialog__foot">
          <div className="pkg-dialog__calc">
            <div className="pkg-dialog__c1">
              <span className="pkg-dialog__label">{t("h.e.pk.dlg.total")}</span>
              <output className="pkg-dialog__val" aria-live="polite">{total > 0 ? won(total) : "—"}</output>
            </div>
            <div className="pkg-dialog__c2">
              <label htmlFor={`${idBase}-price`} className="pkg-dialog__label">{t("h.e.pk.dlg.price")}</label>
              <div className="pkg-dialog__money">
                <input
                  id={`${idBase}-price`}
                  className={priceError ? "input input--err pkg-dialog__num" : "input pkg-dialog__num"}
                  inputMode="numeric"
                  autoComplete="off"
                  value={priceText}
                  onChange={(e) => setPriceText(e.target.value)}
                  onBlur={() => price !== null && setPriceText(formatNumber(price))}
                  aria-invalid={priceError ? true : undefined}
                  aria-describedby={`${idBase}-price-h`}
                />
                <span className="pkg-dialog__unit" aria-hidden="true">{t("h.e.pk.dlg.unit")}</span>
              </div>
              <p id={`${idBase}-price-h`} className={priceError ? "pkg-dialog__err" : "field__hint"} role={priceError ? "alert" : undefined}>{priceError ?? t("h.e.pk.dlg.priceHint")}</p>
            </div>
            <div className="pkg-dialog__c3">
              <span className="pkg-dialog__label">{t("h.e.pk.dlg.discount")}</span>
              <output className="pkg-dialog__val pkg-dialog__val--disc" aria-live="polite">
                {discount === null ? "—" : discountText({ originalPrice: total, packagePrice: price ?? 0, discountPercent: discount, priceAboveTotal: false })}
              </output>
            </div>
          </div>
          {failure ? <p className="pkg-dialog__fail" role="alert"><Icon name="alert" size={16} /><span>{t(failure)}</span></p> : null}
          <div className="pkg-dialog__btns">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>{t("h.e.pk.cancel")}</button>
            <button type="button" className="btn btn--primary" onClick={() => void submit()} disabled={!canSave}>{busy ? t("h.e.pk.dlg.saving") : t("h.e.pk.dlg.save")}</button>
          </div>
        </div>
      </div>
    </dialog>
  );
}

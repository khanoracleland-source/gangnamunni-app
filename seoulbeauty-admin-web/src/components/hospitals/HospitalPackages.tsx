"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import { Pill } from "./parts";
import {
  attentionCount,
  discountText,
  hospitalPackages,
  optionLabel,
  packageWarnings,
  type HospitalPackage,
  type PackageSet,
  type PackageTreatment,
  type PackageWarning,
} from "@/lib/hospitalPackages";
import { formatNumber } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

type Props = {
  hospitalId: number;
  /** The card has been opened once: the packages are read then, not before. */
  opened: boolean;
  /** Told whenever the list is known: the count and how many packages need attention (shown on the folded card). */
  onChange: (summary: { count: number; attention: number }) => void;
  onUnauthorized: () => void;
};

const WARNING_KEYS: Record<PackageWarning, MessageKey> = {
  priceAboveTotal: "h.e.pk.warn.aboveTotal",
  unassigned: "h.e.pk.warn.unassigned",
  optionChanged: "h.e.pk.warn.optionChanged",
};

/**
 * The body of the "treatment packages" card: the stats line and one block per package with its treatments
 * and red warnings. Every change is its own request; the hospital form's own changes are never touched.
 */
export default function HospitalPackages({ hospitalId, opened, onChange, onUnauthorized }: Props) {
  const t = useT();
  // null = not answered yet.
  const [load, setLoad] = useState<{ set: PackageSet } | { failed: true } | null>(null);
  const [tries, setTries] = useState(0);

  const onChangeRef = useRef(onChange);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    onChangeRef.current = onChange;
    onUnauthorizedRef.current = onUnauthorized;
  });

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    void hospitalPackages(hospitalId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.ok) setLoad({ set: res.data });
      else if (res.status === 401) onUnauthorizedRef.current();
      else setLoad({ failed: true });
    });
    return () => controller.abort();
  }, [opened, hospitalId, tries]);

  const set = load && "set" in load ? load.set : null;
  const count = set?.items.length;
  const attention = set ? attentionCount(set.items) : undefined;
  useEffect(() => {
    if (count !== undefined && attention !== undefined) onChangeRef.current({ count, attention });
  }, [count, attention]);

  const retry = () => {
    setLoad(null);
    setTries((n) => n + 1);
  };

  if (load === null) {
    return (
      <div className="pkg" aria-busy="true">
        <p className="pkg__empty" role="status">{t("h.e.pk.loading")}</p>
      </div>
    );
  }
  if (!set) {
    return (
      <div className="pkg">
        <p className="pkg__empty" role="alert">{t("h.e.pk.loadErr")}</p>
        <button type="button" className="btn btn--ghost" onClick={retry}>{t("h.e.pk.retry")}</button>
      </div>
    );
  }

  return (
    <div className="pkg">
      {!set.canManage ? <p className="field__hint">{t("h.e.pk.readOnly")}</p> : !set.writeEnabled ? <p className="field__hint">{t("h.e.pk.writeOff")}</p> : <p className="field__hint">{t("h.e.pk.note")}</p>}
      <dl className="pkg__stats">
        <div><dt>{t("h.e.pk.stat.total")}</dt><dd>{formatNumber(set.stats.total)}</dd></div>
        <div><dt>{t("h.e.pk.stat.active")}</dt><dd>{formatNumber(set.stats.active)}</dd></div>
        <div><dt>{t("h.e.pk.stat.avg")}</dt><dd>{`${Number(set.stats.avgDiscount.toFixed(1))}%`}</dd></div>
      </dl>
      {set.items.length === 0 ? (
        <div className="pkg__empty">
          <strong>{t("h.e.pk.empty.title")}</strong>
          <span>{t("h.e.pk.empty.body")}</span>
        </div>
      ) : (
        <ul className="pkg__list">
          <li className="pkg__hd" aria-hidden="true">
            <span>{t("h.e.pk.col.package")}</span>
            <span>{t("h.e.pk.orig")}</span>
            <span>{t("h.e.pk.price")}</span>
            <span>{t("h.e.pk.discount")}</span>
            <span>{t("h.e.pk.col.status")}</span>
            <span />
          </li>
          {set.items.map((p) => (
            <li key={p.id}>
              <PackageCard pack={p} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const won = (t: ReturnType<typeof useT>, n: number): string => t("h.e.pk.won", { n: formatNumber(n) });

function PackageCard({ pack }: { pack: HospitalPackage }) {
  const t = useT();
  const warnings = packageWarnings(pack);
  return (
    <article className="pkg__card" aria-labelledby={`pk-${pack.id}-n`}>
      {warnings.map((w) => (
        <p key={w} className="pkg__warn" role="status">
          <Icon name="alert" size={16} />
          <span>{t(WARNING_KEYS[w])}</span>
        </p>
      ))}
      <header className="pkg__main">
        <h3 id={`pk-${pack.id}-n`} className="pkg__name" title={pack.name}>{pack.name}</h3>
        {pack.description ? <p className="pkg__desc" title={pack.description}>{pack.description}</p> : null}
      </header>
      <dl className="pkg__sum">
        <div><dt>{t("h.e.pk.orig")}</dt><dd>{won(t, pack.originalPrice)}</dd></div>
        <div className={pack.priceAboveTotal ? "pkg__sum--bad" : undefined}><dt>{t("h.e.pk.price")}</dt><dd>{won(t, pack.packagePrice)}</dd></div>
        <div><dt>{t("h.e.pk.discount")}</dt><dd className="pkg__disc">{discountText(pack)}</dd></div>
      </dl>
      <div className="pkg__stat">
        <Pill tone={pack.isActive ? "on" : "off"}>{pack.isActive ? t("h.e.pk.active") : t("h.e.pk.inactive")}</Pill>
      </div>
      <div className="pkg__act" />
      <ul className="pkg__tr">
        {pack.treatments.map((tr) => (
          <li key={tr.treatmentId}>
            <TreatmentRow tr={tr} />
          </li>
        ))}
      </ul>
    </article>
  );
}

function TreatmentRow({ tr }: { tr: PackageTreatment }) {
  const t = useT();
  const price = tr.option?.effectivePrice ?? 0;
  return (
    <div className="pkg__row">
      <span className="pkg__tn">
        {tr.name}
        {!tr.assigned ? <Pill tone="err">{t("h.e.pk.badge.unassigned")}</Pill> : null}
        {tr.assigned && tr.optionChanged ? <Pill tone="warn">{t("h.e.pk.badge.optionChanged")}</Pill> : null}
      </span>
      <span className="pkg__to">{tr.option ? optionLabel(tr.option) || "—" : "—"}</span>
      <span className="pkg__tp">{price > 0 ? won(t, price) : t("h.e.pk.noPrice")}</span>
    </div>
  );
}

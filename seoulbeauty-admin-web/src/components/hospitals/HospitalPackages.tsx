"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";
import ConfirmDialog from "./ConfirmDialog";
import PackageDialog from "./PackageDialog";
import { Notice, Pill } from "./parts";
import {
  attentionCount,
  deleteHospitalPackage,
  discountText,
  hospitalPackages,
  optionLabel,
  packageFailure,
  packageWarnings,
  updateHospitalPackage,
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
  /** The card is unfolded: the packages are read again each time it is opened (treatments or prices may have changed meanwhile). */
  active: boolean;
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
 * The body of the "treatment packages" card: the stats line and one block per package with its treatments, red
 * warnings and (for an admin who may manage them) the switch, edit and delete. Every action is its own request,
 * saved at once; the hospital form's own changes are never touched.
 */
export default function HospitalPackages({ hospitalId, active, onChange, onUnauthorized }: Props) {
  const t = useT();
  // null = not answered yet.
  const [load, setLoad] = useState<{ set: PackageSet } | { failed: true } | null>(null);
  const [tries, setTries] = useState(0);
  // The window: a package being changed, or {pack: null} for a new one.
  const [dialog, setDialog] = useState<{ pack: HospitalPackage | null } | null>(null);
  const [deleting, setDeleting] = useState<HospitalPackage | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<MessageKey | null>(null);
  // Packages with a switch request in flight.
  const [pending, setPending] = useState<Record<number, true>>({});
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const onChangeRef = useRef(onChange);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    onChangeRef.current = onChange;
    onUnauthorizedRef.current = onUnauthorized;
  });

  // Read at once (the folded card shows how many packages need attention), and again whenever the card is unfolded.
  const loaded = useRef(false);
  useEffect(() => {
    // folding the card needs no new read
    if (!active && loaded.current) return;
    const controller = new AbortController();
    void hospitalPackages(hospitalId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.ok) {
        loaded.current = true;
        setLoad({ set: res.data });
      } else if (res.status === 401) onUnauthorizedRef.current();
      // a failed silent re-read keeps the list that is on screen
      else setLoad((prev) => (prev && "set" in prev ? prev : { failed: true }));
    });
    return () => controller.abort();
  }, [active, hospitalId, tries]);

  const set = load && "set" in load ? load.set : null;
  const count = set?.items.length;
  const attention = set ? attentionCount(set.items) : undefined;
  useEffect(() => {
    if (count !== undefined && attention !== undefined) onChangeRef.current({ count, attention });
  }, [count, attention]);

  const retry = () => {
    loaded.current = false;
    setLoad(null);
    setTries((n) => n + 1);
  };

  /** Reads the list again without a loading state: used when a refusal says the screen is out of date. */
  const refresh = async () => {
    const res = await hospitalPackages(hospitalId);
    if (res.ok) setLoad({ set: res.data });
    else if (res.status === 401) onUnauthorizedRef.current();
  };

  const toggle = async (pack: HospitalPackage) => {
    setNotice(null);
    setPending((prev) => ({ ...prev, [pack.id]: true }));
    const res = await updateHospitalPackage(hospitalId, pack.id, { isActive: !pack.isActive });
    setPending((prev) => {
      const { [pack.id]: _done, ...rest } = prev;
      void _done;
      return rest;
    });
    if (res.ok) setLoad({ set: res.data });
    else if (res.status === 401) onUnauthorizedRef.current();
    else {
      const f = packageFailure(res);
      if (f.refresh) void refresh();
      setNotice(f.key);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const res = await deleteHospitalPackage(hospitalId, deleting.id);
    setDeleteBusy(false);
    if (res.ok) {
      setLoad({ set: res.data });
      setDeleting(null);
    } else if (res.status === 401) onUnauthorizedRef.current();
    else {
      const f = packageFailure(res);
      if (f.refresh) {
        void refresh();
        // the package is gone already (or the list was out of date): nothing is left to confirm
        if (res.status === 404) {
          setDeleting(null);
          setNotice(f.key);
        }
      }
      setDeleteError(f.key);
    }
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

  const canWrite = set.canManage && set.writeEnabled;

  return (
    <div className="pkg">
      {!set.canManage ? <p className="field__hint">{t("h.e.pk.readOnly")}</p> : !set.writeEnabled ? <p className="field__hint">{t("h.e.pk.writeOff")}</p> : <p className="field__hint">{t("h.e.pk.note")}</p>}
      {notice ? <Notice tone="warn" icon="alert">{t(notice)}</Notice> : null}
      <div className="pkg__bar">
        <dl className="pkg__stats">
          <div><dt>{t("h.e.pk.stat.total")}</dt><dd>{formatNumber(set.stats.total)}</dd></div>
          <div><dt>{t("h.e.pk.stat.active")}</dt><dd>{formatNumber(set.stats.active)}</dd></div>
          <div><dt>{t("h.e.pk.stat.avg")}</dt><dd>{`${Number(set.stats.avgDiscount.toFixed(1))}%`}</dd></div>
        </dl>
        {canWrite ? (
          <button type="button" className="btn btn--primary pkg__add" onClick={() => setDialog({ pack: null })}>
            <Icon name="plus" size={18} />
            <span>{t("h.e.pk.add")}</span>
          </button>
        ) : null}
      </div>
      {set.items.length === 0 ? (
        <div className="pkg__empty">
          <strong>{t("h.e.pk.empty.title")}</strong>
          <span>{t("h.e.pk.empty.body")}</span>
          {canWrite ? (
            <button type="button" className="btn btn--primary pkg__cta" onClick={() => setDialog({ pack: null })}>
              <Icon name="plus" size={18} />
              <span>{t("h.e.pk.addFirst")}</span>
            </button>
          ) : null}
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
              <PackageCard
                pack={p}
                canWrite={canWrite}
                busy={pending[p.id] === true}
                onToggle={() => void toggle(p)}
                onEdit={() => setDialog({ pack: p })}
                onDelete={() => {
                  setDeleteError(null);
                  setDeleting(p);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {dialog ? (
        <PackageDialog
          key={dialog.pack?.id ?? "new"}
          hospitalId={hospitalId}
          editing={dialog.pack}
          set={set}
          onSaved={(next) => {
            setLoad({ set: next });
            setNotice(null);
            setDialog(null);
          }}
          onRefresh={() => void refresh()}
          onClose={() => setDialog(null)}
          onUnauthorized={() => onUnauthorizedRef.current()}
        />
      ) : null}
      <ConfirmDialog
        spec={deleting ? { title: t("h.e.pk.delTitle"), name: deleting.name, body: t("h.e.pk.delBody"), confirmLabel: t("h.e.pk.delConfirm"), cancelLabel: t("h.e.pk.cancel"), focus: "cancel", confirmTone: "reject", busyLabel: t("h.e.pk.delBusy") } : null}
        busy={deleteBusy}
        error={deleteError ? t(deleteError) : null}
        onConfirm={() => void confirmDelete()}
        onClose={() => {
          if (!deleteBusy) setDeleting(null);
        }}
      />
    </div>
  );
}

const won = (t: ReturnType<typeof useT>, n: number): string => t("h.e.pk.won", { n: formatNumber(n) });

type CardProps = {
  pack: HospitalPackage;
  canWrite: boolean;
  /** A switch request is in flight. */
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

function PackageCard({ pack, canWrite, busy, onToggle, onEdit, onDelete }: CardProps) {
  const t = useT();
  const warnings = packageWarnings(pack);
  const stateText = pack.isActive ? t("h.e.pk.active") : t("h.e.pk.inactive");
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
        {canWrite ? (
          <button
            type="button"
            role="switch"
            aria-checked={pack.isActive}
            aria-label={pack.name}
            className="pkg__sw"
            onClick={onToggle}
            disabled={busy}
          />
        ) : null}
        {canWrite ? <span className="pkg__swt">{stateText}</span> : <Pill tone={pack.isActive ? "on" : "off"}>{stateText}</Pill>}
      </div>
      <div className="pkg__act">
        {canWrite ? (
          <>
            <button type="button" className="btn btn--ghost pkg__bt" onClick={onEdit} aria-label={`${t("h.e.pk.edit")}: ${pack.name}`} title={t("h.e.pk.edit")}>
              <Icon name="edit" size={18} />
              <span className="pkg__btt">{t("h.e.pk.edit")}</span>
            </button>
            <button type="button" className="btn btn--ghost pkg__bt pkg__bt--del" onClick={onDelete} aria-label={`${t("h.e.pk.delete")}: ${pack.name}`} title={t("h.e.pk.delete")}>
              <Icon name="trash" size={18} />
              <span className="pkg__btt">{t("h.e.pk.delete")}</span>
            </button>
          </>
        ) : null}
      </div>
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

"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import { fetchPointsLedger, fetchPointsTop, memberLabel, signedAmount, typeKey, type PointEntry, type PointsPage, type TopEntry } from "@/lib/points";
import { type ApiResult } from "@/lib/api";
import { pageButtons } from "@/lib/bookings";
import { PHP_ADMIN_URL } from "@/lib/config";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/locale";
import { minuteOf } from "@/lib/members";

/** Loads one answer and keeps the last one on screen while the next page is on its way. */
function useLoad<T>(load: (page: number, signal: AbortSignal) => Promise<ApiResult<T>>) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const key = `${page}:${retry}`;
  const [got, setGot] = useState<{ key: string; res: ApiResult<T> } | null>(null);
  useEffect(() => {
    const c = new AbortController();
    void load(page, c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (!res.ok && res.status === 401) window.location.assign(PHP_ADMIN_URL);
      setGot({ key, res });
    });
    return () => c.abort();
    // `load` is a module function; `key` stands for the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data: got?.res.ok ? got.res.data : null, page, setPage, loading: got?.key !== key, failed: got?.key === key && !got.res.ok, retry: () => setRetry((n) => n + 1), started: got !== null };
}

function Skeleton({ rows }: { rows: number }) {
  const t = useT();
  return (
    <div className="pt-skel" role="status" aria-busy="true" aria-label={t("pt.loading")}>
      {Array.from({ length: rows }, (_, i) => <span key={i} className="pt-skel__row" aria-hidden="true" />)}
    </div>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="pt-none">
      <Icon name="coin" size={28} />
      <h2>{title}</h2>
      <p>{body}</p>
    </div>
  );
}

function TypeBadge({ type, direction }: { type: string; direction: "in" | "out" }) {
  const t = useT();
  const key = typeKey(type);
  return <span className={direction === "in" ? "pt-badge is-in" : "pt-badge is-out"}>{key ? t(key) : type || "—"}</span>;
}

function Pager({ data, onPage }: { data: PointsPage<unknown>; onPage: (n: number) => void }) {
  const t = useT();
  const { page, perPage, total, totalPages } = data;
  return (
    <nav className="pager pt-pager" aria-label={t("pt.pager.label")}>
      {totalPages > 1 ? (
        <>
          <button type="button" className="pager__btn pager__prev" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label={t("pt.prev")}><Icon name="chevron" size={16} /></button>
          {pageButtons(page, totalPages).map((n, i) => n === null ? (
            <span key={`gap${i}`} className="muted pt-pager__gap" aria-hidden="true">…</span>
          ) : (
            <button key={n} type="button" className={n === page || n === 1 || n === totalPages ? "pager__btn" : "pager__btn pt-pager__mid"} aria-current={n === page ? "page" : undefined} aria-label={t("pt.page", { n })} onClick={() => onPage(n)}>{n}</button>
          ))}
          <button type="button" className="pager__btn" disabled={page === totalPages} onClick={() => onPage(page + 1)} aria-label={t("pt.next")}><Icon name="chevron" size={16} /></button>
        </>
      ) : null}
      <p className="pager__info">{t("pt.pager", { from: (page - 1) * perPage + 1, to: Math.min(page * perPage, total), total: formatNumber(total) })}</p>
    </nav>
  );
}

function Frame({ failed, retry, children }: { failed: boolean; retry: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <>
      {failed ? <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={retry}>{t("state.retry")}</button>}>{t("pt.err.list")}</Notice> : null}
      {children}
    </>
  );
}

/** The ledger, newest first: a table from 900px, cards below. */
export function LedgerPanel() {
  const t = useT();
  const s = useLoad<PointsPage<PointEntry>>(fetchPointsLedger);
  const d = s.data;
  if (!d) return <Frame failed={s.failed} retry={s.retry}>{s.failed ? null : <Skeleton rows={6} />}</Frame>;
  if (d.items.length === 0) return <Empty title={t("pt.empty.ledger.title")} body={t("pt.empty.ledger.body")} />;
  return (
    <Frame failed={s.failed} retry={s.retry}>
      <div className={s.loading ? "pt-list is-busy" : "pt-list"}>
        <div className="pt-tablewrap">
          <table className="pt-table" aria-label={t("pt.ledger.list")}>
            <colgroup><col className="c-id" /><col className="c-member" /><col className="c-type" /><col className="c-amount" /><col className="c-balance" /><col className="c-reason" /><col className="c-date" /></colgroup>
            <thead>
              <tr>
                <th scope="col">{t("pt.col.id")}</th><th scope="col">{t("pt.col.member")}</th><th scope="col">{t("pt.col.type")}</th>
                <th scope="col" className="is-num">{t("pt.col.amount")}</th><th scope="col" className="is-num">{t("pt.col.balance")}</th>
                <th scope="col">{t("pt.col.reason")}</th><th scope="col">{t("pt.col.date")}</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((e) => (
                <tr key={e.id}>
                  <td className="muted">{e.id}</td>
                  <td className="pt-ell" title={`${memberLabel(e.memberId, e.memberNo)} (#${e.memberNo})`}>{memberLabel(e.memberId, e.memberNo)} <span className="muted">#{e.memberNo}</span></td>
                  <td><TypeBadge type={e.type} direction={e.direction} /></td>
                  <td className={e.direction === "in" ? "is-num pt-amt is-in" : "is-num pt-amt is-out"}>{signedAmount(e)}</td>
                  <td className="is-num">{formatNumber(e.balance)} P</td>
                  <td className="pt-reason">{e.reason || "—"}</td>
                  <td className="pt-nw">{minuteOf(e.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="pt-cards" aria-label={t("pt.ledger.list")}>
          {d.items.map((e, i) => (
            <li key={e.id} style={{ "--i": i } as CSSProperties}>
              <article className="pt-card">
                <div className="pt-card__top">
                  <b className="pt-ell">{memberLabel(e.memberId, e.memberNo)} <span className="muted">#{e.memberNo}</span></b>
                  <span className={e.direction === "in" ? "pt-amt is-in" : "pt-amt is-out"}>{signedAmount(e)}</span>
                </div>
                <TypeBadge type={e.type} direction={e.direction} />
                {e.reason ? <p className="pt-card__reason">{e.reason}</p> : null}
                <p className="pt-card__meta"><span>{t("pt.balance.after", { n: formatNumber(e.balance) })}</span><span>{minuteOf(e.createdAt)}</span></p>
              </article>
            </li>
          ))}
        </ul>
        <Pager data={d} onPage={s.setPage} />
      </div>
    </Frame>
  );
}

/** The members with the highest balance. */
export function TopPanel() {
  const t = useT();
  const s = useLoad<TopEntry[]>((_page, signal) => fetchPointsTop(signal));
  const items = s.data;
  if (!items) return <Frame failed={s.failed} retry={s.retry}>{s.failed ? null : <Skeleton rows={6} />}</Frame>;
  if (items.length === 0) return <Empty title={t("pt.empty.top.title")} body={t("pt.empty.top.body")} />;
  return (
    <Frame failed={s.failed} retry={s.retry}>
      <div className="pt-list">
        <div className="pt-tablewrap">
          <table className="pt-table pt-table--top" aria-label={t("pt.top.list")}>
            <colgroup><col className="c-rank" /><col className="c-member" /><col className="c-balance" /><col className="c-tx" /></colgroup>
            <thead>
              <tr><th scope="col">{t("pt.col.rank")}</th><th scope="col">{t("pt.col.member")}</th><th scope="col" className="is-num">{t("pt.col.balance")}</th><th scope="col" className="is-num">{t("pt.col.tx")}</th></tr>
            </thead>
            <tbody>
              {items.map((u, i) => (
                <tr key={u.memberNo}>
                  <td className="muted">{i + 1}</td>
                  <td className="pt-ell">{memberLabel(u.memberId, u.memberNo)} <span className="muted">#{u.memberNo}</span></td>
                  <td className="is-num pt-amt is-in">{formatNumber(u.balance)} P</td>
                  <td className="is-num">{formatNumber(u.txCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="pt-cards" aria-label={t("pt.top.list")}>
          {items.map((u, i) => (
            <li key={u.memberNo} style={{ "--i": i } as CSSProperties}>
              <article className="pt-card">
                <div className="pt-card__top">
                  <b className="pt-ell"><span className="muted">{i + 1}.</span> {memberLabel(u.memberId, u.memberNo)} <span className="muted">#{u.memberNo}</span></b>
                  <span className="pt-amt is-in">{formatNumber(u.balance)} P</span>
                </div>
                <p className="pt-card__meta"><span>{t("pt.col.tx")} {formatNumber(u.txCount)}</span></p>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}

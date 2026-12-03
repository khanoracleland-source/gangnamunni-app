"use client";

import type { ReactNode } from "react";
import type { Dir } from "@/lib/settlement";

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function ArrowRight() {
  return <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" {...stroke}><path d="M4 10h12M11 5l5 5-5 5" /></svg>;
}

export function InfoIcon({ size = 18 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" {...stroke}><circle cx="10" cy="10" r="7.5" /><path d="M10 9v5M10 6.5v.5" /></svg>;
}

/** A column head that sorts: the arrow shows the direction while the column is the active sort. */
export function SortTh({ label, active, dir, onSort, right = false }: { label: string; active: boolean; dir: Dir; onSort: () => void; right?: boolean }) {
  return (
    <th scope="col" className={right ? "st-r" : undefined} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className={`st-sortbtn${active ? "" : " st-sortbtn--idle"}${right ? " st-sortbtn--r" : ""}`} onClick={onSort}>
        {label}
        <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true" {...stroke} style={active && dir === "asc" ? { transform: "rotate(180deg)" } : undefined}>
          {active ? <path d="M10 4v12M5 11l5 5 5-5" /> : <path d="M6 8l4-4 4 4M6 12l4 4 4-4" />}
        </svg>
      </button>
    </th>
  );
}

/** Status of a hospital's balance: an icon and a word, never colour alone. */
export function StatusPill({ status, children }: { status: "unsettled" | "partly_settled" | "fully_settled"; children: ReactNode }) {
  const cls = status === "unsettled" ? "st-pill--none" : status === "partly_settled" ? "st-pill--part" : "st-pill--done";
  return (
    <span className={`st-pill ${cls}`}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        {status === "fully_settled" ? <path d="M2.5 6.2l2.4 2.4 4.6-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> : (
          <>
            <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
            {status === "partly_settled" ? <path d="M6 1.8a4.2 4.2 0 010 8.4z" fill="currentColor" /> : null}
          </>
        )}
      </svg>
      {children}
    </span>
  );
}

/** Quick range: this month / last month. Pressed while the dates are exactly that month. */
export function QuickRange({ from, to, onPick, labels, group, ranges }: {
  from: string; to: string; onPick: (r: { from: string; to: string }) => void; labels: [string, string]; group: string; ranges: [{ from: string; to: string }, { from: string; to: string }];
}) {
  return (
    <div className="st-seg" role="group" aria-label={group}>
      {ranges.map((r, i) => (
        <button key={i} type="button" aria-pressed={from === r.from && to === r.to} onClick={() => onPick(r)}>{labels[i]}</button>
      ))}
    </div>
  );
}

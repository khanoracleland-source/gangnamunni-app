"use client";

import { biggestDrop, type FunnelPlatform, type FunnelRange, type FunnelStats, type FunnelStep } from "@/lib/signupFunnel";
import { formatNumber, formatClock } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

type Load = { kind: "loading" } | { kind: "error" } | { kind: "ready"; stats: FunnelStats; at: Date };

const pct = (n: number) => `${n.toFixed(1)}%`;
const stepKey = (key: string): MessageKey | null => (["page_enter", "code_send", "code_entered", "submit_click", "account_created"].includes(key) ? (`sf.step.${key}` as MessageKey) : null);

type Props = {
  range: FunnelRange;
  platform: FunnelPlatform;
  ranges: readonly FunnelRange[];
  platforms: readonly FunnelPlatform[];
  onRange: (r: FunnelRange) => void;
  onPlatform: (p: FunnelPlatform) => void;
  load: Load;
  onReload: () => void;
};

/** Filters + the numbers: summary sentence, then one row per step (bar = share that reached it, hatching = share lost since the step before). */
export default function FunnelBoard({ range, platform, ranges, platforms, onRange, onPlatform, load, onReload }: Props) {
  const t = useT();
  const seg = <V extends string>(label: MessageKey, values: readonly V[], current: V, set: (v: V) => void, name: (v: V) => MessageKey) => (
    <div className="sf-ctl">
      <span>{t(label)}</span>
      <div className="seg" role="group" aria-label={t(label)}>
        {values.map((v) => (
          <button key={v} type="button" aria-pressed={v === current} onClick={() => set(v)}>{t(name(v))}</button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="sf">
      <div className="sf-controls" role="group" aria-label={t("sf.filters")}>
        {seg("sf.range", ranges, range, onRange, (v) => `sf.range.${v}` as MessageKey)}
        {seg("sf.platform", platforms, platform, onPlatform, (v) => `sf.platform.${v}` as MessageKey)}
        {load.kind === "ready" ? <span className="sf-asof">{t("sf.asof", { time: formatClock(load.at) })}</span> : null}
      </div>
      {load.kind === "loading" ? <Skeleton /> : null}
      {load.kind === "error" ? (
        <div className="sf-note sf-note--error" role="alert">
          <h3>{t("sf.error.title")}</h3>
          <p>{t("sf.error.body")}</p>
          <div className="sf-acts"><button type="button" className="btn btn--primary" onClick={onReload}>{t("sf.error.retry")}</button></div>
        </div>
      ) : null}
      {load.kind === "ready" ? <Result stats={load.stats} onReload={onReload} /> : null}
    </div>
  );
}

function Skeleton() {
  const t = useT();
  return (
    <div aria-busy="true" role="status" aria-label={t("sf.loading")}>
      <div className="sf-skel" style={{ width: "60%", height: 34, marginBottom: 24 }} />
      {[0, 1, 2, 3, 4].map((i) => (
        <div className="sf-skrow" key={i}><div className="sf-skel" /><div className="sf-skel" /><div className="sf-skel" /></div>
      ))}
    </div>
  );
}

function Result({ stats, onReload }: { stats: FunnelStats; onReload: () => void }) {
  const t = useT();
  const first = stats.steps[0];
  const last = stats.steps[stats.steps.length - 1];
  if (!stats.available || first.visitors === 0) {
    return (
      <div className="sf-note">
        <h3>{t("sf.empty.title")}</h3>
        <p>{t(stats.available ? "sf.empty.noVisits" : "sf.empty.body")}</p>
        <div className="sf-acts"><button type="button" className="btn btn--ghost" onClick={onReload}>{t("sf.refresh")}</button></div>
      </div>
    );
  }
  const big = biggestDrop(stats.steps);
  return (
    <>
      <section className="sf-section">
        <h2>{t("sf.summary")}</h2>
        <div className="sf-sum">
          <div>
            <div className="sf-fig">{pct(stats.overall)}<small>{t("sf.overall")}</small></div>
            <p className="sf-sent">
              {t("sf.sentence", { start: formatNumber(first.visitors), end: formatNumber(last.visitors) })}
              {big ? ` ${t("sf.sentenceBig", { step: big.step, drop: big.dropFromPrev.toFixed(1) })}` : ""}
            </p>
          </div>
          <dl className="sf-plat">
            <dt>{t("sf.webRate")}</dt><dd>{pct(stats.completion.web)}</dd>
            <dt>{t("sf.appRate")}</dt><dd>{pct(stats.completion.app)}</dd>
          </dl>
        </div>
      </section>
      <section className="sf-section">
        <h2>{t("sf.steps")}</h2>
        <p className="sf-desc">{t("sf.stepsDesc")}</p>
        <table className="sf-ft">
          <caption className="sr-only">{t("sf.caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("sf.col.step")}</th>
              <th scope="col">{t("sf.col.bar")}</th>
              <th scope="col" className="r">{t("sf.col.visitors")}</th>
              <th scope="col" className="r">{t("sf.col.ofStart")}</th>
              <th scope="col" className="r">{t("sf.col.drop")}</th>
            </tr>
          </thead>
          <tbody>
            {stats.steps.map((s, i) => <Row key={s.step} s={s} prev={i > 0 ? stats.steps[i - 1] : null} isBig={big?.step === s.step} />)}
          </tbody>
        </table>
        <div className="sf-legend"><span><em />{t("sf.legend.reach")}</span><span><em className="h" />{t("sf.legend.drop")}</span></div>
      </section>
    </>
  );
}

function Row({ s, prev, isBig }: { s: FunnelStep; prev: FunnelStep | null; isBig: boolean }) {
  const t = useT();
  const key = stepKey(s.key);
  const lost = prev ? Math.max(0, prev.visitors - s.visitors) : 0;
  return (
    <tr className={isBig ? "is-big" : undefined}>
      <td className="c-step"><div className="sf-step"><span className="sf-n">{s.step}</span><span>{key ? t(key) : s.label}</span></div></td>
      <td className="c-bar" aria-hidden="true">
        <div className="sf-bar">
          <i style={{ width: `${s.ofStart}%` }} />
          {prev ? <u className={isBig ? "hatch--loss" : "hatch"} style={{ left: `${s.ofStart}%`, width: `${Math.max(0, prev.ofStart - s.ofStart)}%` }} /> : null}
        </div>
      </td>
      <td className="r" data-l={t("sf.col.visitors")}><span className="sf-vis">{t("sf.people", { n: formatNumber(s.visitors) })}</span></td>
      <td className="r" data-l={t("sf.col.ofStart")}>{pct(s.ofStart)}</td>
      <td className="r" data-l={t("sf.col.drop")}>
        {prev ? (
          <>
            {isBig ? <><span className="sf-loss">−{s.dropFromPrev.toFixed(1)}%</span> <span className="sf-pill">{t("sf.biggest")}</span></> : s.dropFromPrev > 0 ? <>−{s.dropFromPrev.toFixed(1)}%</> : <>0%</>}
            <br /><span className="sf-sub">{t("sf.people", { n: formatNumber(lost) })}</span>
          </>
        ) : "—"}
      </td>
    </tr>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import AdminShell from "../AdminShell";
import { Notice } from "../hospitals/parts";
import HeldPanel from "./HeldPanel";
import FeeLink from "./FeeLink";
import { ArrowRight } from "./parts";
import PendingPanel from "./PendingPanel";
import TransferredPanel from "./TransferredPanel";
import { ErrorScreen, ForbiddenScreen, LoadingScreen, RedirectingScreen, type ErrorKind } from "../StateScreens";
import { fetchMe, type Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { fetchOverview, parseStage, STAGES, won, type Overview, type Stage } from "@/lib/settlement";

type Phase = "loading" | "ready" | "forbidden" | "redirecting" | "error";
const leaveToLogin = () => window.location.assign(loginUrl());

/** Settlement: the three boxes (A held, B pending, C transferred) and the list of the chosen box. */
export default function SettlementPage() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("loading");
  const [errorKind, setErrorKind] = useState<ErrorKind>("load");
  const [me, setMe] = useState<Me | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const res = await fetchMe(controller.signal);
      if (controller.signal.aborted) return;
      if (res.ok) {
        setMe(res.data);
        if (!res.data.features.payments) {
          setErrorKind("paymentsOff");
          setPhase("error");
        } else setPhase("ready");
        return;
      }
      if (res.status === 401) {
        setPhase("redirecting");
        leaveToLogin();
      } else if (res.status === 403) setPhase("forbidden");
      else {
        setErrorKind(res.status === 404 ? "disabled" : res.status === 503 ? "session" : "load");
        setPhase("error");
      }
    })();
    return () => controller.abort();
  }, [attempt]);

  let screen: ReactNode = null;
  if (phase === "loading") screen = <LoadingScreen text={t("st.loading")} />;
  else if (phase === "redirecting") screen = <RedirectingScreen />;
  else if (phase === "forbidden") screen = <ForbiddenScreen variant="hospitals" />;
  else if (phase === "error") screen = <ErrorScreen kind={errorKind} onRetry={() => { setPhase("loading"); setAttempt((n) => n + 1); }} retrying={false} />;

  return (
    <AdminShell admin={me?.admin ?? null} features={me?.features ?? null} title={t("st.title")} description={t("st.subtitle")} screen={screen}>
      {phase === "ready" && me ? <Board me={me} /> : null}
    </AdminShell>
  );
}

function Board({ me }: { me: Me }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stage = parseStage(params.get("stage"));
  const [overview, setOverview] = useState<Overview | null>(null);
  // "off": the server answered 404 (the settlement switch is off); "failed": any other failure.
  const [problem, setProblem] = useState<"off" | "failed" | null>(null);
  const [tick, setTick] = useState(0);
  // A counter the lists bump after a write, so the boxes above are read again.
  const [changed, setChanged] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    void fetchOverview(c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (res.ok) {
        setOverview(res.data);
        setProblem(null);
      } else if (res.status === 401) leaveToLogin();
      else setProblem(res.status === 404 ? "off" : "failed");
    });
    return () => c.abort();
  }, [tick, changed]);

  const pick = (s: Stage) => {
    const next = new URLSearchParams(params.toString());
    next.set("stage", s);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = STAGES.indexOf(stage);
    let n = i;
    if (e.key === "ArrowRight") n = (i + 1) % STAGES.length;
    else if (e.key === "ArrowLeft") n = (i + STAGES.length - 1) % STAGES.length;
    else return;
    e.preventDefault();
    pick(STAGES[n]);
    document.getElementById(`st-stage-${STAGES[n]}`)?.focus();
  };

  if (problem === "off") return <Notice tone="warn" icon="alert">{t("st.off")}</Notice>;

  const value: Record<Stage, string> = {
    held: overview ? won(overview.held.amount) : "—",
    pending: overview ? won(overview.pending.unsettled) : "—",
    transferred: overview ? won(overview.transferred.total) : "—",
  };
  const sub: Record<Stage, string> = {
    held: overview ? t("st.card.held", { payments: won(overview.held.payments), hospitals: won(overview.held.hospitals) }) : " ",
    pending: overview ? t("st.card.pending", { hospitals: won(overview.pending.hospitals) }) : " ",
    transferred: overview ? t("st.card.transferred", { hospitals: won(overview.transferred.hospitals) }) : " ",
  };

  const letters: Record<Stage, string> = { held: "A", pending: "B", transferred: "C" };

  return (
    <div className="st-page">
      <div className="st-head">
        <Link href="/payments" className="btn btn--ghost btn--sm">{t("st.back")}</Link>
        <div className="st-head__r">
          <span className="st-role" role="status"><span className="sr-only">{t("st.role.as")}</span>{t(`role.${me.admin.role}` as never)}</span>
          {me.admin.role === "super_admin" ? <FeeLink /> : null}
        </div>
      </div>

      {problem === "failed" ? (
        <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.err.load")}</Notice>
      ) : null}
      {overview?.truncated ? <Notice tone="info" icon="info">{t("st.truncated")}</Notice> : null}

      <section className={overview === null && problem === null ? "bk-busy" : undefined} aria-label={t("st.flow")} aria-busy={overview === null && problem === null}>
        <div className="st-flow" role="tablist" aria-label={t("st.tabs")} onKeyDown={onKey}>
          {STAGES.map((s, i) => {
            const on = stage === s;
            return (
              <Fragment key={s}>
                {i > 0 ? (
                  <div className="st-hop" aria-hidden="true"><ArrowRight />{s === "transferred" ? <span>{t("st.flow.hop")}</span> : null}</div>
                ) : null}
                <button type="button" role="tab" id={`st-stage-${s}`} aria-selected={on} aria-controls="st-panel" tabIndex={on ? 0 : -1} className="st-stage" onClick={() => pick(s)}>
                  <span className="st-stage__k"><b>{letters[s]}</b>{t(`st.flow.${s}` as never)}</span>
                  <span className="st-stage__s">{t(`st.flow.${s}.sub` as never)}</span>
                  <strong className="st-stage__v">{value[s]}<small>{t("st.unit")}</small></strong>
                  <span className="st-stage__n">{sub[s]}</span>
                </button>
              </Fragment>
            );
          })}
        </div>
      </section>

      <div id="st-panel" role="tabpanel" aria-labelledby={`st-stage-${stage}`}>
        <Panel stage={stage} me={me} onChanged={() => setChanged((n) => n + 1)} />
      </div>
    </div>
  );
}

/** The list of the chosen stage. Each stage's list is its own component (added with its stage). */
function Panel({ stage, me, onChanged }: { stage: Stage; me: Me; onChanged: () => void }) {
  if (stage === "held") return <HeldPanel me={me} onChanged={onChanged} />;
  if (stage === "pending") return <PendingPanel me={me} onChanged={onChanged} />;
  return <TransferredPanel me={me} onChanged={onChanged} />;
}

"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import AdminShell from "../AdminShell";
import { ErrorScreen, ForbiddenScreen, LoadingScreen, RedirectingScreen, type ErrorKind } from "../StateScreens";
import { LedgerPanel, TopPanel } from "./PointsLists";
import { fetchMe, type Me } from "@/lib/api";
import { PHP_ADMIN_URL } from "@/lib/config";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

type Phase = "loading" | "ready" | "forbidden" | "redirecting" | "error";
type Tab = "ledger" | "top";
const TABS: { id: Tab; label: MessageKey }[] = [
  { id: "ledger", label: "pt.tab.ledger" },
  { id: "top", label: "pt.tab.top" },
];
const leaveToLogin = () => window.location.assign(PHP_ADMIN_URL);

/** Points: the ledger and the balance ranking. Super admin only. */
export default function PointsPage() {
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
        if (res.data.admin.role !== "super_admin") setPhase("forbidden");
        else if (!res.data.features.points) {
          setErrorKind("pointsOff");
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
  if (phase === "loading") screen = <LoadingScreen text={t("pt.loading")} />;
  else if (phase === "redirecting") screen = <RedirectingScreen />;
  else if (phase === "forbidden") screen = <ForbiddenScreen variant="hospitals" />;
  else if (phase === "error") screen = <ErrorScreen kind={errorKind} onRetry={() => { setPhase("loading"); setAttempt((n) => n + 1); }} retrying={false} />;

  return (
    <AdminShell admin={me?.admin ?? null} features={me?.features ?? null} title={t("pt.title")} description={t("pt.subtitle")} screen={screen}>
      {phase === "ready" && me ? <Board /> : null}
    </AdminShell>
  );
}

function Board() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("ledger");
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});

  // Arrow keys move between the tabs (the focused one is the selected one).
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0 && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : (i + step + TABS.length) % TABS.length;
    setTab(TABS[next].id);
    refs.current[TABS[next].id]?.focus();
  };

  return (
    <div className="pt-page">
      <div className="pt-tabs" role="tablist" aria-label={t("pt.tabs")}>
        {TABS.map((x, i) => (
          <button
            key={x.id}
            ref={(el) => { refs.current[x.id] = el; }}
            type="button"
            role="tab"
            id={`pt-tab-${x.id}`}
            aria-selected={tab === x.id}
            aria-controls={`pt-panel-${x.id}`}
            tabIndex={tab === x.id ? 0 : -1}
            className="pt-tab"
            onClick={() => setTab(x.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t(x.label)}
          </button>
        ))}
      </div>
      <div className="pt-panel" role="tabpanel" id={`pt-panel-${tab}`} aria-labelledby={`pt-tab-${tab}`} key={tab}>
        {tab === "ledger" ? <LedgerPanel /> : <TopPanel />}
      </div>
    </div>
  );
}

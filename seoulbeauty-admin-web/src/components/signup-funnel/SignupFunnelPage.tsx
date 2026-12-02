"use client";

import { useEffect, useState, type ReactNode } from "react";
import AdminShell from "../AdminShell";
import { ErrorScreen, ForbiddenScreen, LoadingScreen, RedirectingScreen, type ErrorKind } from "../StateScreens";
import FunnelBoard from "./FunnelBoard";
import { fetchMe, type Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { FUNNEL_PLATFORMS, FUNNEL_RANGES, fetchSignupFunnel, type FunnelPlatform, type FunnelRange, type FunnelStats } from "@/lib/signupFunnel";
import { useT } from "@/lib/locale";

type Phase = "loading" | "ready" | "forbidden" | "redirecting" | "error";
type Load = { kind: "loading" } | { kind: "error" } | { kind: "ready"; stats: FunnelStats; at: Date };
const leaveToLogin = () => window.location.assign(loginUrl());

/** Sign-up funnel statistics (super admin): page frame = who may open it; the board below loads the numbers. */
export default function SignupFunnelPage() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("loading");
  const [errorKind, setErrorKind] = useState<ErrorKind>("load");
  const [me, setMe] = useState<Me | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [range, setRange] = useState<FunnelRange>("7d");
  const [platform, setPlatform] = useState<FunnelPlatform>("all");
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const res = await fetchMe(controller.signal);
      if (controller.signal.aborted) return;
      if (res.ok) {
        setMe(res.data);
        setPhase(res.data.admin.scope === "all" ? "ready" : "forbidden");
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

  useEffect(() => {
    if (phase !== "ready") return;
    const controller = new AbortController();
    void fetchSignupFunnel(range, platform, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.ok) setLoad({ kind: "ready", stats: res.data, at: new Date() });
      else if (res.status === 401) leaveToLogin();
      else if (res.status === 403) setPhase("forbidden");
      else if (res.status === 404) { setErrorKind("disabled"); setPhase("error"); }
      else setLoad({ kind: "error" });
    });
    return () => controller.abort();
  }, [phase, range, platform, tick]);

  // The screen goes back to "loading" in the handlers (not in the effect): a new period / platform / retry starts a new load.
  const pick = <T,>(set: (v: T) => void) => (v: T) => { setLoad({ kind: "loading" }); set(v); };

  let screen: ReactNode = null;
  if (phase === "loading") screen = <LoadingScreen text={t("sf.loading")} />;
  else if (phase === "redirecting") screen = <RedirectingScreen />;
  else if (phase === "forbidden") screen = <ForbiddenScreen />;
  else if (phase === "error") screen = <ErrorScreen kind={errorKind} onRetry={() => { setPhase("loading"); setAttempt((n) => n + 1); }} retrying={false} />;

  return (
    <AdminShell admin={me?.admin ?? null} features={me?.features ?? null} title={t("sf.title")} description={t("sf.subtitle")} screen={screen}>
      {phase === "ready" ? (
        <FunnelBoard
          range={range}
          platform={platform}
          ranges={FUNNEL_RANGES}
          platforms={FUNNEL_PLATFORMS}
          onRange={pick(setRange)}
          onPlatform={pick(setPlatform)}
          load={load}
          onReload={() => { setLoad({ kind: "loading" }); setTick((n) => n + 1); }}
        />
      ) : null}
    </AdminShell>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../Icon";
import { fetchFeeRates } from "@/lib/api";
import { useT } from "@/lib/locale";

/** The link to fee management (super admin). A red dot sits before it while a confirmed fee period is ending or has ended with no rate to follow. */
export default function FeeLink() {
  const t = useT();
  const [alerts, setAlerts] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    void fetchFeeRates(c.signal).then((res) => {
      if (!c.signal.aborted && res.ok) setAlerts(res.data.alerts.length);
    });
    return () => c.abort();
  }, []);
  return (
    <Link href="/payments/fee-rates" className="btn btn--ghost btn--sm st-feelink">
      {alerts > 0 ? <span className="st-dot" role="img" aria-label={t("st.fee.alert")} title={t("st.fee.alert")} /> : null}
      <Icon name="gear" size={14} />{t("st.fee.link")}
    </Link>
  );
}

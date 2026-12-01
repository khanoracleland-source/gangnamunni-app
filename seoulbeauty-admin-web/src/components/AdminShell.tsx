"use client";

import { useContext, useEffect, type ReactNode } from "react";
import { FrameSession } from "./AdminFrame";
import type { Admin, Features } from "@/lib/api";

type Props = {
  /** null until /v1/me has answered (or when it refused). */
  admin: Admin | null;
  /** Pages the server has switched on; null together with `admin`. */
  features?: Features | null;
  title: string;
  description: string;
  /** Right side of the page heading (last update, refresh button). */
  actions?: ReactNode;
  /** Collapsible explanation under the heading. */
  intro?: ReactNode;
  /** When set, replaces the whole page body (heading included): loading, error and access screens. */
  screen?: ReactNode;
  children: ReactNode;
};

/**
 * The content area of an admin page: heading and body. The top bar and the menu belong to the frame in the root layout
 * (AdminFrame); this tells the frame who is signed in so it can draw the right menu.
 */
export default function AdminShell({ admin, features = null, title, description, actions, intro, screen, children }: Props) {
  const report = useContext(FrameSession);
  useEffect(() => {
    if (admin && report) report(admin, features);
  }, [admin, features, report]);

  if (screen) return <main id="content" className="main main--state" tabIndex={-1}>{screen}</main>;
  return (
    <main id="content" className="main" tabIndex={-1}>
      <div className="page">
        <div className="page-head">
          <div className="page-head__text">
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          {actions}
        </div>
        {intro}
        {children}
      </div>
    </main>
  );
}

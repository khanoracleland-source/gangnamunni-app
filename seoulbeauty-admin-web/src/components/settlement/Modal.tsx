"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import Icon from "../Icon";
import { useT } from "@/lib/locale";

/** A native <dialog> (Esc, focus trap and return of focus come with it). Mount it with a `key` so every opening starts fresh. */
export default function Modal({ title, busy = false, onClose, children }: { title: string; busy?: boolean; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      className="dialog st-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => { if (busy) e.preventDefault(); }}
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}
    >
      <div className="dialog__box st-dlg">
        <div className="dialog__head">
          <h2 id={titleId} className="dialog__title">{title}</h2>
          <button type="button" className="ibtn dialog__close" onClick={close} disabled={busy} aria-label={t("m.close")} title={t("m.close")}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

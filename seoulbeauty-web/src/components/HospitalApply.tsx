"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ApiError, api, type HospitalApplySummary } from "@/lib/api";
import { copyText, shareUrl } from "@/lib/clipboard";
import BottomSheet, { type BottomSheetHandle } from "./BottomSheet";
import { useToast } from "./Toast";
import logo from "@/assets/images/apply-logo.jpg";
import hand from "@/assets/images/apply-hand.png";
import iconSearch from "@/assets/icons/apply-search.svg";
import iconPrice from "@/assets/icons/apply-price.svg";
import iconBooking from "@/assets/icons/apply-booking.svg";
import iconClinic from "@/assets/icons/apply-clinic.svg";
import styles from "./HospitalApply.module.css";

const DEPARTMENTS = ["피부과", "성형외과", "피부과·성형외과", "치과", "기타"];
const SIDO = [
  "서울특별시", "부산광역시", "대구광역시", "인천광역시", "광주광역시", "대전광역시", "울산광역시", "세종특별자치시", "경기도",
  "강원특별자치도", "충청북도", "충청남도", "전북특별자치도", "전라남도", "경상북도", "경상남도", "제주특별자치도",
];
const PHONE_RE = /^01[016789]-?\d{3,4}-?\d{4}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_MESSAGE = "잠시 후 다시 신청해 주세요. (짧은 시간에 너무 많이 신청했어요)";

const WHY: { icon: string; title: string; desc: string }[] = [
  { icon: iconSearch.src, title: "시술·지역 검색에 노출", desc: "고객이 원하는 시술과 지역으로 검색할 때 우리 병원이 함께 보여요." },
  { icon: iconPrice.src, title: "시술 가격 직접 등록", desc: "시술별 가격을 등록하고, 낮은가격·평점·인기순 비교 목록에 노출돼요." },
  { icon: iconBooking.src, title: "병원이 확인하고 확정하는 예약", desc: "예약 요청을 병원이 먼저 확인하고, 고객 결제가 끝나면 예약이 확정돼요." },
  { icon: iconClinic.src, title: "병원 소개 페이지 제공", desc: "의료진, 병원 내부, 시술 정보, 시술후기를 한 페이지에서 보여줘요." },
];
const PROCESS: { title: string; desc: string }[] = [
  { title: "입점 신청", desc: "아래 신청서를 작성해 주세요." },
  { title: "담당자 상담", desc: "담당자가 연락드려 입점 조건과 진행 방법을 안내해요." },
  { title: "계약·서류 제출", desc: "계약서와 필요 서류를 제출해 주세요." },
  { title: "병원 정보 등록", desc: "담당자가 보내드리는 PDF 가이드에 맞춰 로고, 병원 사진, 의료진, 시술·이벤트 상세페이지 정보를 등록해요." },
  { title: "서비스 오픈", desc: "검수가 끝나면 서울미녀 앱에 병원이 노출돼요." },
];
const AFTER: { title: string; desc: string }[] = [
  { title: "담당자 상담", desc: "담당자가 연락드려 입점 조건과 진행 방법을 안내해요." },
  { title: "PDF 가이드 전달", desc: "이미지 규격과 등록 방법을 정리한 PDF 가이드를 보내드려요." },
  { title: "계약·서류 제출", desc: "계약서와 필요 서류를 제출해 주세요." },
  { title: "병원 정보 등록 · 오픈", desc: "가이드에 맞춰 정보를 등록하면 검수 후 서울미녀 앱에 노출돼요." },
];
const ASSETS = ["병원 로고", "대표 썸네일", "병원 내부 사진", "의료진 사진·소개", "시술 상세페이지"];

const EMPTY = { hospitalName: "", department: "", sido: "", addressDetail: "", manager: "", phone: "", email: "", memo: "", website: "" };
type Form = typeof EMPTY;

const cx = (...names: (string | false)[]): string => names.filter(Boolean).map((n) => styles[n as string]).join(" ");
/** 01012345678 -> 010-1234-5678 while typing (digits only, 11 at most). */
const hyphenate = (v: string): string => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  return d.length > 7 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
};

/**
 * Elements marked `data-reveal` get the "in" class the first time they enter the viewport (those already on screen get it at once,
 * and so does everything with reduced motion). The class is set on the node itself: these elements never change their className
 * in React, so a re-render leaves it in place.
 */
function useReveal(root: React.RefObject<HTMLElement | null>, view: string) {
  useEffect(() => {
    const items = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-reveal]") ?? []);
    if (!items.length) return;
    const show = (el: Element) => el.classList.add(styles.isIn);
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) { items.forEach(show); return; }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) { show(entry.target); io.unobserve(entry.target); }
    }, { threshold: 0.08, rootMargin: "0px 0px -4% 0px" });
    for (const el of items) {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight && rect.bottom > 0) show(el); else io.observe(el);
    }
    return () => io.disconnect();
  }, [root, view]);
}

function Header({ onShare }: { onShare: () => void }) {
  return (
    <header className={styles.aboutHeader}>
      <Link className={styles.aboutBrand} href="/" aria-label="서울미녀 홈">{/* eslint-disable-line @next/next/no-img-element */}<img src={logo.src} alt="서울미녀" /></Link>
      <button type="button" className={styles.aboutShare} onClick={onShare} aria-label="공유하기">
        <span>공유하기</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M14 3h7v7M21 3 10 14M9 3H3v18h18v-6" /></svg>
      </button>
    </header>
  );
}

function Steps({ items, done }: { items: { title: string; desc: string }[]; done?: boolean }) {
  return (
    <ol className={styles.stepList}>
      {items.map((s, i) => (
        <li key={s.title} className={cx("step", !!done && (i === 0 ? "stepNow" : "stepNext"))} data-reveal>
          <span className={styles.stepDot} aria-hidden="true" />
          <div className={styles.stepBody}>
            <h3 className={styles.stepTitle}>{s.title}{done && i === 0 && <> <span className={styles.stepNowBadge}>지금 단계</span></>}</h3>
            <p className={styles.stepDesc}>{s.desc}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

const Documents = () => (
  <ul className={styles.checkList}>
    <li>사업자등록증</li>
    <li>의료기관 개설신고증명서<br />(또는 개설허가증)</li>
    <li>정산용 통장 사본</li>
  </ul>
);

/** 개인정보 수집·이용 동의 전문: a centred dialog with its own close button; closes on the button, the dim or Esc, Tab stays inside. */
function PrivacyDialog({ onClose }: { onClose: () => void }) {
  const [shown, setShown] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    setShown(false);
    window.setTimeout(onClose, 200); // the fade-out
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => setShown(true)); // one frame later, so the transition runs
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close(); return; }
      if (e.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>("a[href], button");
      if (!focusable?.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [close]);

  return createPortal(
    <div className={cx("pvOverlay", shown && "isOpen")} onClick={(e) => { if (!dialogRef.current?.contains(e.target as Node)) close(); }}>
      <div className={styles.pvDialog} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="pvTitle">
        <div className={styles.pvHead}>
          <h2 className={styles.pvTitle} id="pvTitle">개인정보 수집·이용 동의</h2>
          <button type="button" className={styles.pvClose} ref={closeBtn} onClick={close} aria-label="닫기">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
          </button>
        </div>
        <div className={styles.pvBody}>
          <p className={styles.pvIntro}>셀럽몰 주식회사(이하 &apos;회사&apos;)는 서울미녀 입점 상담을 위해 아래와 같이 개인정보를 수집·이용합니다. 내용을 확인하신 후 동의 여부를 결정해 주세요.</p>
          <dl className={styles.pvTable}>
            <div className={styles.pvRow}><dt>수집 목적</dt><dd>입점 신청 접수, 입점 상담 및 진행 안내</dd></div>
            <div className={styles.pvRow}><dt>수집 항목</dt><dd>(필수) 병원명, 진료과목, 병원 지역, 담당자 성함, 연락처, 이메일<br />(선택) 상세 주소, 문의 내용</dd></div>
            <div className={styles.pvRow}><dt>보유 기간</dt><dd><strong>입점 상담 완료 후 1년</strong><br />보유 기간이 지나면 지체 없이 파기합니다.</dd></div>
          </dl>
          <h3 className={styles.pvH3}>동의를 거부할 권리</h3>
          <p className={styles.pvP}>개인정보 수집·이용에 동의하지 않으실 수 있어요. 다만 필수 항목에 동의하지 않으면 입점 신청 접수와 상담 안내가 어려워요.</p>
          <h3 className={styles.pvH3}>문의</h3>
          <p className={styles.pvP}>개인정보와 관련한 문의는 <span className={styles.pvTodo}>[개인정보 보호책임자 연락처 담당자지정]</span>로 보내주세요. 자세한 내용은 <Link href="/privacy" target="_blank" rel="noopener">서울미녀 개인정보 처리방침</Link>에서 확인할 수 있어요.</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 병원 입점 안내 + 입점 신청서: five full-screen sections and the form; after a stored application the "received" screen replaces them. */
export default function HospitalApply() {
  const toast = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const formSecRef = useRef<HTMLElement>(null);
  const failRef = useRef<BottomSheetHandle>(null);
  const sending = useRef(false);
  const [f, setF] = useState<Form>(EMPTY);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [serverError, setServerError] = useState("");
  const [failOpen, setFailOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  /** undefined = the form; null = received without a summary; otherwise what the applicant sent */
  const [received, setReceived] = useState<HospitalApplySummary | null | undefined>(undefined);
  const done = received !== undefined;

  useReveal(rootRef, done ? "done" : "form");
  useEffect(() => { if (done) window.scrollTo(0, 0); }, [done]);
  const closePrivacy = useCallback(() => setPrivacyOpen(false), []);

  const share = async () => {
    const ok = await copyText(`우리 병원도 서울미녀에 등록해보세요!\n서울미녀 병원 입점 안내\n${shareUrl()}`);
    toast(ok ? "링크가 복사되었습니다." : "링크 복사에 실패했습니다.");
  };

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = key === "phone" ? hyphenate(e.target.value) : e.target.value;
    setF((prev) => ({ ...prev, [key]: value }));
  };

  /** The sentence under the form, and the field it is about scrolled into view and focused. */
  const invalid = (message: string, name: string) => {
    setFormError(message);
    const el = formRef.current?.querySelector<HTMLElement>(`[name="${name}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  };

  const send = async () => {
    if (sending.current) return;
    setFormError(""); setServerError("");
    if (!f.hospitalName.trim()) return invalid("병원명을 입력해 주세요.", "hospital_name");
    if (!f.department) return invalid("진료과목을 선택해 주세요.", "department");
    if (!f.sido) return invalid("병원 지역(시/도)을 선택해 주세요.", "sido");
    if (!f.manager.trim()) return invalid("담당자 성함을 입력해 주세요.", "manager");
    if (!PHONE_RE.test(f.phone.replace(/\s/g, ""))) return invalid("연락처를 010-0000-0000 형식으로 입력해 주세요.", "phone");
    if (!EMAIL_RE.test(f.email.trim())) return invalid("이메일을 정확히 입력해 주세요. 승인 시 이 주소로 관리자 계정이 발급돼요.", "email");
    if (!agree) return invalid("개인정보 수집·이용에 동의해 주세요.", "privacy_agree");
    sending.current = true; setBusy(true);
    try {
      const res = await api.hospitalApply({ ...f, privacyAgree: true });
      setReceived(res.summary);
    } catch (err) {
      // 400 / 409 / 429 carry a sentence for the applicant (wrong field, e-mail already used, too many); anything else is "could not send"
      const told = err instanceof ApiError && [400, 409, 429].includes(err.status);
      const message = told && err.body?.success === false && typeof err.body.message === "string" ? err.body.message : told && err.status === 429 ? RATE_MESSAGE : "";
      if (message) { setServerError(message); formSecRef.current?.scrollIntoView({ block: "start" }); }
      else setFailOpen(true);
    } finally { sending.current = false; setBusy(false); }
  };

  if (done) {
    return (
      <div className={styles.aboutPage} ref={rootRef}>
        <div>
          <Header onShare={share} />
          <section className={styles.doneHero}>
            <span className={styles.doneCheck} aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
            </span>
            <h1 className={styles.doneH1} id="done-title">입점 신청이 접수되었어요!</h1>
            <p className={styles.doneSub}>남겨주신 연락처로 담당자가<br />영업일 이내에 연락드려요.</p>
            <p className={styles.donePill}>2027년 6월까지 입점비 0원 적용</p>
            {received && (
              <div className={styles.doneSummary}>
                <h2 className={styles.doneSummaryTitle}>신청 내용</h2>
                <dl className={styles.doneDl}>
                  <div><dt>병원명</dt><dd>{received.hospitalName}</dd></div>
                  <div><dt>진료과목</dt><dd>{received.department}</dd></div>
                  <div><dt>병원 지역</dt><dd>{received.sido}</dd></div>
                  <div><dt>담당자</dt><dd>{received.manager}</dd></div>
                  <div><dt>연락처</dt><dd>{received.phone}</dd></div>
                </dl>
              </div>
            )}
          </section>
          <section className={styles.doneFlow} aria-labelledby="done-flow-title">
            <h2 className={styles.doneH2} id="done-flow-title">앞으로 이렇게 진행돼요</h2>
            <Steps items={AFTER} done />
          </section>
          <section className={styles.donePrep} aria-labelledby="done-prep-title">
            <h2 className={styles.doneH2} id="done-prep-title">미리 준비하면 더 빨라요</h2>
            <Documents />
            <Link className={cx("submitBtn", "doneBtn")} href="/">확인했어요</Link>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.aboutPage} ref={rootRef}>
      <div>
        <section className={cx("page", "pageHero")}>
          <Header onShare={share} />
          <div className={styles.applyHero}>
            <p className={cx("applyEyebrow", "reveal")} data-reveal>FOR CLINICS</p>
            <div className={styles.applyTitleRow}>
              <h1 id="apply-title" className={cx("applyTitle", "reveal")} data-reveal>우리 병원 시술을<br />찾는 고객과<br />바로 연결하세요</h1>
              <span className={styles.scrollHint} aria-hidden="true">{/* eslint-disable-line @next/next/no-img-element */}<img src={hand.src} alt="" width={184} height={268} /></span>
            </div>
          </div>
          <div className={styles.applyOffer} aria-label="광고비 혜택 안내">
            <p className={cx("applyLead", "reveal")} data-reveal>피부과·성형외과 미용시술 가격 비교 플랫폼 서울미녀에 병원을 등록하고, 시술·지역으로 병원을 찾는 고객을 만나보세요.</p>
            <div className={styles.offerCard}>
              <p className={cx("applyOfferTop", "reveal")} data-reveal>지금 신청하면</p>
              <p className={cx("applyOfferMain", "reveal")} data-reveal>모든 광고비 <span className={styles.offerFree}>0원</span></p>
              <p className={cx("applyOfferSub", "reveal")} data-reveal>2027년 6월까지 입점비 없이 시작하세요</p>
            </div>
          </div>
        </section>

        <section className={cx("page", "applyWhy")} aria-labelledby="apply-why-title">
          <p className={cx("applyEyebrow", "reveal")} data-reveal>WHY SEOUL BEAUTY</p>
          <h2 id="apply-why-title" className={cx("applyH2", "applyH2Why", "reveal")} data-reveal>서울미녀와 함께하면<br />이런 점이 좋아요</h2>
          <ul className={styles.whyList}>
            {WHY.map((w) => (
              <li key={w.title} className={cx("whyCard", "reveal")} data-reveal>
                <span className={styles.whyIcon} aria-hidden="true">{/* eslint-disable-line @next/next/no-img-element */}<img src={w.icon} alt="" /></span>
                <div className={styles.whyBody}>
                  <h3 className={styles.whyTitle}>{w.title}</h3>
                  <p className={styles.whyDesc}>{w.desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className={cx("page", "applyProcess")} aria-labelledby="apply-process-title">
          <p className={cx("applyEyebrow", "reveal")} data-reveal>PROCESS</p>
          <h2 id="apply-process-title" className={cx("applyH2", "reveal")} data-reveal>입점은 이렇게 진행돼요</h2>
          <Steps items={PROCESS} />
        </section>

        <section className={cx("page", "applyCheck")} aria-labelledby="apply-check-title">
          <p className={cx("applyEyebrow", "reveal")} data-reveal>CHECKLIST</p>
          <h2 id="apply-check-title" className={cx("applyH2", "reveal")} data-reveal>미리 준비해 주세요</h2>
          <div className={cx("checkCard", "reveal")} data-reveal>
            <h3 className={styles.checkTitle}>계약 서류</h3>
            <Documents />
            <p className={styles.checkNote}><span aria-hidden="true">※</span>세부 서류는 상담 시 다시 안내드려요.</p>
          </div>
          <div className={cx("checkCard", "reveal")} data-reveal>
            <h3 className={styles.checkTitle}>병원 페이지 등록 자료</h3>
            <ul className={styles.assetGrid}>{ASSETS.map((a) => <li key={a}>{a}</li>)}</ul>
            <p className={styles.checkNote}><span aria-hidden="true">※</span>필요한 이미지 규격과 등록 방법은 입점 신청 후 담당자가 PDF 가이드로 보내드려요. 시술 상세페이지는 의료광고 관련 법령을 지켜 작성해 주세요.</p>
          </div>
        </section>

        <section className={cx("page", "applyFormSec")} aria-labelledby="apply-form-title" ref={formSecRef}>
          <p className={cx("applyEyebrow", "reveal")} data-reveal>APPLY</p>
          <h2 id="apply-form-title" className={cx("applyH2", "reveal")} data-reveal>입점 신청서</h2>
          <p className={cx("formLead", "reveal")} data-reveal>
            신청 후 담당자가 영업일 이내에 연락드려요.<br />
            [운영시간 월 ~ 금 10:00 ~ 18:00, 공휴일 휴무]<br />
            <span className={styles.reqMark}>*</span> 표시는 필수 항목이에요.
          </p>
          <form className={cx("formCard", "reveal")} data-reveal ref={formRef} onSubmit={(e) => { e.preventDefault(); void send(); }} noValidate>
            {/* not for people: kept off screen and out of the tab order; a script that fills it is not stored */}
            <div className={styles.hp} aria-hidden="true"><label>홈페이지<input type="text" name="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></label></div>
            {serverError && <p className={cx("formError", "formErrorServer")} role="alert">{serverError}</p>}
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="af-name">병원명 <span className={styles.reqMark}>*</span></label>
              <input className={styles.input} type="text" id="af-name" name="hospital_name" value={f.hospitalName} onChange={set("hospitalName")} placeholder="예) 서울미녀피부과의원" maxLength={100} required />
            </div>
            <fieldset className={styles.field}>
              <legend className={styles.fieldLabel}>진료과목 <span className={styles.reqMark}>*</span></legend>
              <div className={styles.chipGroup}>
                {DEPARTMENTS.map((d, i) => (
                  <label key={d} className={styles.chip}><input type="radio" name="department" value={d} checked={f.department === d} onChange={set("department")} required={i === 0} /><span>{d}</span></label>
                ))}
              </div>
            </fieldset>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="af-sido">병원 지역 <span className={styles.reqMark}>*</span></label>
              <div className={styles.selectWrap}>
                <select className={cx("input", "select")} id="af-sido" name="sido" value={f.sido} onChange={set("sido")} required>
                  <option value="">시/도 선택</option>
                  {SIDO.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <input className={cx("input", "mtSm")} type="text" name="address_detail" value={f.addressDetail} onChange={set("addressDetail")} placeholder="상세 주소" maxLength={200} aria-label="상세 주소" />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="af-manager">담당자 성함 <span className={styles.reqMark}>*</span></label>
              <input className={styles.input} type="text" id="af-manager" name="manager" value={f.manager} onChange={set("manager")} placeholder="성함 / 직책" maxLength={50} required />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="af-phone">연락처 <span className={styles.reqMark}>*</span></label>
              <input className={styles.input} type="tel" id="af-phone" name="phone" inputMode="numeric" maxLength={13} value={f.phone} onChange={set("phone")} placeholder="010-0000-0000" required />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="af-email">이메일 <span className={styles.reqMark}>*</span></label>
              <input className={styles.input} type="email" id="af-email" name="email" value={f.email} onChange={set("email")} placeholder="clinic@example.com" maxLength={150} required />
            </div>
            <div className={styles.field}>
              <label className={styles.fieldLabel} htmlFor="af-memo">문의 내용</label>
              <textarea className={cx("input", "textarea")} id="af-memo" name="memo" rows={5} maxLength={2000} value={f.memo} onChange={set("memo")} placeholder="궁금한 점이나 상담 희망 시간을 남겨주세요." />
            </div>
            <hr className={styles.formHr} />
            <div className={styles.agreeRow}>
              <label className={styles.agree}>
                <input type="checkbox" name="privacy_agree" id="af-agree" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
                <span className={styles.agreeBox} aria-hidden="true" />
                <span className={styles.agreeText}>[필수] 개인정보 수집·이용에 동의합니다.</span>
              </label>
              <button type="button" className={styles.agreeToggle} onClick={() => setPrivacyOpen(true)} aria-haspopup="dialog">보기</button>
            </div>
            <div className={styles.privacyBox}>
              <p>수집 항목: 병원명, 담당자 성함, 연락처, 이메일</p>
              <p>이용 목적: 입점 상담 및 안내</p>
              <p>보유 기간: 입점 상담 완료 후 1년</p>
            </div>
            {formError && <p className={styles.formError} role="alert">{formError}</p>}
            <button type="submit" className={styles.submitBtn} disabled={busy}>{busy ? "신청 중..." : "입점 신청하기"}</button>
          </form>
        </section>
      </div>

      {privacyOpen && <PrivacyDialog onClose={closePrivacy} />}

      <BottomSheet ref={failRef} open={failOpen} onClose={() => setFailOpen(false)} label="신청서를 보내지 못했어요">
        <div className={styles.sheetBody}>
          <span className={styles.sheetIcon} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 7v6.5" /><path d="M12 17h.01" /></svg>
          </span>
          <h2 className={styles.sheetTitle}>신청서를 보내지 못했어요</h2>
          <p className={styles.sheetDesc}>일시적인 네트워크 문제일 수 있어요.<br />잠시 후 다시 시도해 주세요.</p>
          <div className={styles.sheetContact}>
            <p className={styles.sheetContactTitle}>계속 실패한다면 아래로 연락 주세요.</p>
            <p className={styles.sheetContactMail}><a href="mailto:info@seoulbeauty.app">info@seoulbeauty.app</a></p>
          </div>
          <div className={styles.sheetActions}>
            <button type="button" className={cx("sheetBtn", "sheetBtnPrimary")} onClick={() => failRef.current?.closeThen(() => { void send(); })}>다시 시도하기</button>
            <button type="button" className={cx("sheetBtn", "sheetBtnGhost")} onClick={() => failRef.current?.closeThen(() => formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }))}>신청서로 돌아가기</button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}

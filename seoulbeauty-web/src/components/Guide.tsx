"use client";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { COACH, SLIDES, TABS } from "./GuideSlides";
import styles from "./Guide.module.css";

/** "다시 보지 않기" is remembered under the key the earlier guide page used, so a visitor who dismissed the hint there stays dismissed. */
const HIDE_KEY = "seoulBeauty.aboutGuide.coachHidden";
/** The page is drawn for this width; narrower screens get the same drawing, zoomed down. */
const BASE_W = 440;
/** For each slide: where its tab starts and how many slides the tab has (the row of squares above the title). */
const GROUPS = SLIDES.map((s) => ({ start: SLIDES.findIndex((x) => x.tab === s.tab), len: SLIDES.filter((x) => x.tab === s.tab).length }));

const cx = (...names: (string | false)[]): string => names.filter(Boolean).map((n) => styles[n as string]).join(" ");
const noop = () => () => {};
const coachDismissed = (): boolean => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };
const reducedMotion = (): boolean => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const slideAt = (track: HTMLElement): number => Math.max(0, Math.min(SLIDES.length - 1, Math.round(track.scrollLeft / (track.clientWidth || 1))));
const goTo = (track: HTMLElement | null, index: number) => track?.scrollTo({ left: index * track.clientWidth, behavior: reducedMotion() ? "auto" : "smooth" });

/** The squares of one tab; the coloured run grows to the current slide once the swipe has come to rest. */
function Dots({ len, pos, still }: { len: number; pos: number; still: boolean }) {
  if (len < 2) return <div className={styles.guideDots} aria-hidden="true" style={{ visibility: "hidden" }}><i /></div>;
  const cells = Array.from({ length: len }, (_, i) => <i key={i} />);
  return (
    <div className={cx("guideDots", still && "noAnim")} aria-hidden="true">
      <span className={styles.dotsRail} style={{ "--p": pos } as CSSProperties}>
        {cells}
        <span className={styles.drWin}><span className={styles.drLive}>{cells}</span></span>
      </span>
    </div>
  );
}

/** 이용 가이드: header with five tabs, a sideways track of slides and, on the first visit, a layer that explains the swipe. */
export default function Guide() {
  const router = useRouter();
  const guideRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const coachRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const slideRefs = useRef<(HTMLElement | null)[]>([]);
  const activeRef = useRef(0);
  /** the slide under the finger (tab highlight, the screen's entrance animation) */
  const [active, setActive] = useState(0);
  /** the slide the track has come to rest on (the squares) */
  const [settled, setSettled] = useState(0);
  const [closed, setClosed] = useState(false);
  // The server and the first client render keep the layer hidden; the stored choice is read after that.
  const dismissed = useSyncExternalStore(noop, coachDismissed, () => true);
  const still = useSyncExternalStore(noop, reducedMotion, () => false);
  const coachOpen = !dismissed && !closed;
  const activeTab = SLIDES[active].tab;

  useEffect(() => { activeRef.current = active; });

  // The guide owns the whole screen: the document behind it neither scrolls nor rubber-bands.
  useEffect(() => {
    const body = document.body.style, root = document.documentElement.style;
    const prev = { overflow: body.overflow, overscroll: root.overscrollBehavior };
    body.overflow = "hidden"; root.overscrollBehavior = "none";
    return () => { body.overflow = prev.overflow; root.overscrollBehavior = prev.overscroll; };
  }, []);

  // Screens narrower than BASE_W: draw BASE_W wide and zoom down, with --vw / --vh following the drawn size.
  // --hdr is the header's height (the first-visit layer starts under it). Before paint, so a narrow screen never shows the unscaled page.
  useLayoutEffect(() => {
    const fit = () => {
      const el = guideRef.current, track = trackRef.current;
      if (!el || !track) return;
      const vw = window.innerWidth, vh = window.innerHeight, z = Math.min(1, vw / BASE_W);
      if (z < 1) {
        el.style.zoom = String(z); el.style.maxWidth = "none"; el.style.width = `${vw / z}px`; el.style.height = `${vh / z}px`;
        el.style.setProperty("--vw", `${vw / z / 100}px`); el.style.setProperty("--vh", `${vh / z / 100}px`);
      } else {
        el.style.zoom = ""; el.style.maxWidth = ""; el.style.width = ""; el.style.height = "";
        el.style.removeProperty("--vw"); el.style.removeProperty("--vh");
      }
      el.style.setProperty("--hdr", `${topRef.current?.offsetHeight ?? 0}px`);
      el.dataset.fit = "1";
      track.scrollLeft = activeRef.current * track.clientWidth; // keep the same slide after a resize
    };
    let timer = 0;
    const onTurn = () => { timer = window.setTimeout(fit, 200); };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", onTurn);
    return () => { window.clearTimeout(timer); window.removeEventListener("resize", fit); window.removeEventListener("orientationchange", onTurn); };
  }, []);

  // Swipe: the nearest slide becomes active at once; the squares follow when the track stops (scrollend, or a short pause where it is missing).
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const hasScrollEnd = "onscrollend" in window;
    let timer = 0;
    const rest = () => setSettled(slideAt(track));
    const onScroll = () => {
      if (!track.clientWidth) return;
      setActive(slideAt(track));
      if (!hasScrollEnd) { window.clearTimeout(timer); timer = window.setTimeout(rest, 110); }
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    if (hasScrollEnd) track.addEventListener("scrollend", rest);
    return () => { window.clearTimeout(timer); track.removeEventListener("scroll", onScroll); track.removeEventListener("scrollend", rest); };
  }, []);

  // The active tab stays visible in the tab row.
  useEffect(() => {
    const tab = tabRefs.current[TABS.findIndex((t) => t.key === activeTab)];
    tab?.scrollIntoView({ block: "nearest", inline: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  }, [activeTab]);

  // Price bars of the first screen: from 0 to their values each time the slide opens. Written straight to the nodes:
  // they belong to the static screen markup, which React never renders again.
  useEffect(() => {
    const slide = slideRefs.current[active];
    const fills = Array.from(slide?.querySelectorAll<HTMLElement>("[data-w]") ?? []);
    const values = Array.from(slide?.querySelectorAll<HTMLElement>("[data-v]") ?? []);
    if (!fills.length) return;
    const draw = (e: number) => {
      for (const f of fills) f.style.width = `${Number(f.dataset.w) * e}%`;
      for (const v of values) v.textContent = `${Math.round(Number(v.dataset.v) * e).toLocaleString("ko-KR")}원`;
    };
    if (reducedMotion()) { draw(1); return; }
    let frame = 0, start = 0;
    const step = (now: number) => {
      if (!start) start = now;
      const p = Math.min(1, (now - start) / 1000);
      draw(1 - Math.pow(1 - p, 3));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  useEffect(() => { if (coachOpen) coachRef.current?.focus({ preventScroll: true }); }, [coachOpen]);

  // Keyboard: Esc closes the first-visit layer; otherwise the arrows move between slides.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (coachOpen) { if (e.key === "Escape") setClosed(true); return; }
      if (e.key === "ArrowRight" && active < SLIDES.length - 1) goTo(trackRef.current, active + 1);
      if (e.key === "ArrowLeft" && active > 0) goTo(trackRef.current, active - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [coachOpen, active]);

  const goBack = () => { if (window.history.length > 1) router.back(); else router.push("/"); };
  const closeCoach = (forever: boolean) => {
    if (forever) { try { localStorage.setItem(HIDE_KEY, "1"); } catch { /* private mode: it shows again next time */ } }
    setClosed(true);
  };

  return (
    <div className={styles.guide} ref={guideRef}>
      <header className={styles.guideTop} ref={topRef}>
        <div className={styles.guideBar}>
          <button type="button" className={styles.guideBack} onClick={goBack} aria-label="뒤로 가기">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4 7 12l8 8" /></svg>
          </button>
          <h1 className={styles.guideTitle}>이용 가이드</h1>
        </div>
        <nav className={styles.guideTabs} role="tablist" aria-label="이용 가이드 단계">
          {TABS.map((t, i) => (
            <button key={t.key} type="button" className={styles.guideTab} role="tab" aria-selected={t.key === activeTab} ref={(el) => { tabRefs.current[i] = el; }}
              onClick={() => goTo(trackRef.current, SLIDES.findIndex((s) => s.tab === t.key))}>{t.label}</button>
          ))}
        </nav>
      </header>

      <div className={styles.guideTrack} ref={trackRef} aria-live="polite">
        {SLIDES.map((s, i) => (
          <section key={s.id} className={cx("guideSlide", i === active && "isActive")} data-tab={s.tab} aria-labelledby={s.id} ref={(el) => { slideRefs.current[i] = el; }}>
            <Dots len={GROUPS[i].len} pos={Math.max(0, Math.min(GROUPS[i].len - 1, settled - GROUPS[i].start))} still={still} />
            <h2 className={styles.slideTitle} id={s.id}>{s.title}</h2>
            <p className={styles.slideLead}>{s.lead}</p>
            {s.screen}
          </section>
        ))}
      </div>

      <div className={styles.coach} ref={coachRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="coachTitle" hidden={!coachOpen}>
        {COACH}
        <div className={styles.coachActions}>
          <button type="button" className={cx("coachLink", "u")} onClick={() => closeCoach(true)}>다시 보지 않기</button>
          <button type="button" className={styles.coachLink} onClick={() => closeCoach(false)}>닫기</button>
        </div>
      </div>
    </div>
  );
}

/* eslint-disable @next/next/no-img-element */
import type { CSSProperties, ReactNode } from "react";
import logo from "@/assets/images/guide-logo.svg";
import clinic from "@/assets/images/guide-clinic.jpg";
import appIcon from "@/assets/images/guide-appicon.png";
import hand from "@/assets/images/guide-hand.png";
import styles from "./Guide.module.css";

/** The drawn screens of the guide (이용 가이드): static markup only, every figure in them is an example. Behaviour lives in Guide.tsx. */

const cx = (...names: string[]): string => names.map((n) => styles[n]).join(" ");
/** Animation order of an element inside its screen (read by the stylesheet as --i / --k / --s). */
const v = (vars: Record<string, number>): CSSProperties => vars as CSSProperties;

export const TABS = [
  { key: "start", label: "시작하기" },
  { key: "browse", label: "찾아보기" },
  { key: "book", label: "예약하기" },
  { key: "pay", label: "결제하기" },
  { key: "review", label: "후기작성" },
] as const;
export type GuideTab = (typeof TABS)[number]["key"];
export interface GuideSlide { tab: GuideTab; id: string; title: ReactNode; lead: ReactNode; screen: ReactNode }

export const SLIDES: GuideSlide[] = [
  {
    tab: "start",
    id: "s-start-1",
    title: <>미용시술 가격, 한곳에서 비교하세요</>,
    lead: <>피부과·성형외과 미용시술 가격을<br /><strong>병원별로 한눈에 비교</strong>할 수 있어요</>,
    screen: (
      <div className={styles.mock}>
        <h3 className={styles.mockTitle}>같은 시술, 가격은 어떻게 다를까요?</h3>
        <div className={styles.compare}>
          <p className={styles.compareHead}>관자 필러 1cc (예시) · 강남 지역 등록 가격</p>
          <dl>
            <div className={styles.barRow}>
              <dt>A 병원</dt>
              <dd className={styles.barTrack}><span className={styles.barFill} data-w="27" /></dd>
              <dd className={styles.barValue} data-v="39000">39,000원</dd>
            </div>
            <div className={styles.barRow}>
              <dt>B 병원</dt>
              <dd className={styles.barTrack}><span className={styles.barFill} data-w="54" /></dd>
              <dd className={styles.barValue} data-v="55000">55,000원</dd>
            </div>
            <div className={styles.barRow}>
              <dt>C 병원</dt>
              <dd className={styles.barTrack}><span className={styles.barFill} data-w="81" /></dd>
              <dd className={styles.barValue} data-v="72000">72,000원</dd>
            </div>
          </dl>
          <span className={styles.compareBadge}>병원별 가격을 한눈에!</span>
        </div>
        <p className={styles.mockNote}>동일하거나 유사한 미용시술도<br />병원과 이벤트에 따라 다양한 가격으로 제공돼요</p>
        <ul className={styles.hospList}>
          <li className={styles.hosp}>
            <div className={styles.hospThumb} aria-hidden="true">A 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>A 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>30,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
          <li className={styles.hosp}>
            <div className={styles.hospThumb} aria-hidden="true">B 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>B 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>50,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
          <li className={styles.hosp}>
            <div className={styles.hospThumb} aria-hidden="true">C 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>C 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>60,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
        </ul>
      </div>
    ),
  },
  {
    tab: "start",
    id: "s-start-2",
    title: <>간편하게 시작하세요</>,
    lead: <><strong>카카오톡 · 구글 · Apple · 이메일</strong>{" 중"}<br />자주 쓰는 계정으로 바로 시작할 수 있어요</>,
    screen: (
      <div className={cx("mock", "mockLogin", "mockAnim")}>
        <div className={cx("loginBrand", "anim", "aLogo")}><img src={logo.src} alt="서울미녀 SEOUL BEAUTY" width="210" height="76" /></div>
        <div className={cx("loginBox", "anim", "aBox")}>
          <span className={cx("loginBadge", "anim", "aBadge")}>자주 쓰는 계정으로 시작!</span>
          <ul className={styles.loginBtns} aria-label="로그인 방법 예시">
            <li className={cx("lb", "lbKakao", "anim", "aBtn")} style={v({ "--i": 0 })}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3C6.48 3 2 6.48 2 10.78c0 2.76 1.82 5.18 4.57 6.56l-.93 3.47c-.08.3.25.54.51.36l4.1-2.73c.57.08 1.16.12 1.75.12 5.52 0 10-3.48 10-7.78S17.52 3 12 3Z" /></svg>
              카카오톡으로 시작하기
            </li>
            <li className={cx("lb", "lbGoogle", "anim", "aBtn")} style={v({ "--i": 1 })}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.4-.18-2.07H12v3.91h5.38a4.6 4.6 0 0 1-2 3.02v2.54h3.24c1.9-1.75 2.98-4.33 2.98-7.4Z" />
                <path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.42l-3.24-2.54c-.9.6-2.05.96-3.38.96-2.61 0-4.82-1.760-5.61-4.13H3.04v2.62A10 10 0 0 0 12 22Z" />
                <path fill="#FBBC05" d="M6.39 13.87A6 6 0 0 1 6.08 12c0-.65.11-1.28.31-1.870V7.51H3.04A10 10 0 0 0 2 12c0 1.61.39 3.14 1.04 4.49l3.35-2.62Z" />
                <path fill="#EA4335" d="M12 6c1.47 0 2.79.51 3.83 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.96 5.51l3.35 2.62C7.18 7.760 9.39 6 12 6Z" />
              </svg>
              구글로 시작하기
            </li>
            <li className={cx("lb", "lbApple", "anim", "aBtn")} style={v({ "--i": 2 })}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.05 12.54c-.02-2.19 1.79-3.25 1.87-3.3a4.02 4.02 0 0 0-3.17-1.72c-1.33-.14-2.62.8-3.3.8-.7 0-1.74-.78-2.88-.76a4.2 4.2 0 0 0-3.540 2.16c-1.53 2.65-.39 6.54 1.08 8.68.74 1.05 1.6 2.23 2.74 2.19 1.11-.05 1.53-.7 2.87-.7 1.33 0 1.72.7 2.88.67 1.2-.02 1.95-1.05 2.66-2.11a8.6 8.6 0 0 0 1.22-2.48 3.77 3.77 0 0 1-2.43-3.43ZM14.88 6.1a3.83 3.83 0 0 0 .88-2.75 3.9 3.9 0 0 0-2.54 1.31 3.65 3.65 0 0 0-.9 2.65 3.22 3.22 0 0 0 2.56-1.21Z" /></svg>
              Apple로 시작하기
            </li>
            <li className={cx("lb", "lbEmail", "anim", "aBtn")} style={v({ "--i": 3 })}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h17A1.5 1.5 0 0 1 22 5.5v.3l-10 6.4L2 5.8zM2 8.2l10 6.4 10-6.4v10.3a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5z" /></svg>
              이메일로 시작하기
            </li>
          </ul>
        </div>
        <p className={cx("loginLinks", "anim", "aFoot")} aria-hidden="true"><span>계정 찾기</span><span>문의하기</span><span>회원가입</span></p>
        <p className={cx("loginCaptcha", "anim", "aFoot")} aria-hidden="true">이 페이지는 Google reCAPTCHA의 보호를 받아 사용자가<br />로봇이 아님을 확인합니다.<br /><u>자세히 보기</u></p>
      </div>
    ),
  },
  {
    tab: "browse",
    id: "s-browse-1",
    title: <>시술별로 찾아보세요</>,
    lead: <><strong>리프팅 · 보톡스 · 필러</strong>{" 등 카테고리에서"}<br />원하는 시술을 골라보세요</>,
    screen: (
      <div className={cx("mock", "mockCat", "mockAnim")}>
        <h3 className={cx("mockTitle", "anim", "aFade")}>시술찾기</h3>
        <div className={styles.catWrap}>
          <ul className={styles.catSide} aria-label="카테고리 예시">
            <li className={cx("anim", "aSide", "isOn")} style={v({ "--i": 0 })}>리프팅</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 1 })}>HIFU</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 2 })}>보톡스</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 3 })}>HA 필러</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 4 })}>고분자필러</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 5 })}>콜라겐 주사</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 6 })}>연어주사</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 7 })}>부스터</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 8 })}>니들 RF</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 9 })}>색소</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 10 })}>제모</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 11 })}>스킨케어</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 12 })}>실리프팅</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 13 })}>눈성형</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 14 })}>코성형</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 15 })}>윤곽성형</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 16 })}>가슴수술</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 17 })}>지방성형</li>
            <li className={cx("anim", "aSide")} style={v({ "--i": 18 })}>치아</li>
          </ul>
          <div className={styles.catMain}>
            <div className={cx("catBox", "anim", "aBox")}><ul className={styles.catItems} aria-label="리프팅 시술 예시">
                <li className={cx("anim", "aItem")} style={v({ "--i": 0 })}>온다 리프팅</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 1 })}>티타늄</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 2 })}>인모드</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 3 })}>울타이트</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 4 })}>튠페이스</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 5 })}>써마지FLX</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 6 })}>텐써마</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 7 })}>울리지오</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 8 })}>덴서티</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 9 })}>세르프</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 10 })}>볼뉴머</li>
                <li className={cx("anim", "aItem")} style={v({ "--i": 11 })}>쿨페이스</li>
              </ul></div>
            <span className={cx("catBadge", "anim", "aBadge")}>카테고리에서 골라보세요!</span>
          </div>
        </div>
      </div>
    ),
  },
  {
    tab: "browse",
    id: "s-browse-2",
    title: <>지역별로 찾아보세요</>,
    lead: <><strong>여러 지역</strong>을 한 번에 선택하고<br /><strong>필터 선택 완료</strong>를 눌러주세요</>,
    screen: (
      <div className={cx("mock", "mockRegion", "mockAnim")} aria-hidden="true">
        <div className={cx("rgSearch", "anim", "aFade")}>
          <span className={styles.rgInput}>시술, 병원 이름을 검색해보세요</span>
          {" "}
          <span className={styles.rgPick}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M12 21s-7-6.3-7-11.5A7 7 0 0 1 19 9.5C19 14.7 12 21 12 21z" />
              <circle cx="12" cy="9.5" r="2.6" />
            </svg>
            지역 선택
          </span>
        </div>
        <div className={cx("rgBox", "anim", "aBox")}>
          <ul className={styles.rgGroup}>
            <li className={styles.rgOn} style={v({ "--k": 0 })}><i />강남</li>
            <li><i />신사</li>
            <li><i />압구정</li>
            <li><i />청담</li>
            <li><i />교대</li>
            <li><i />삼성</li>
            <li><i />송파</li>
            <li className={styles.rgOn} style={v({ "--k": 1 })}><i />천호</li>
            <li><i />목동</li>
            <li><i />강북</li>
            <li><i />노원</li>
          </ul>
          <ul className={styles.rgGroup}>
            <li><i />인천</li>
            <li><i />성남</li>
            <li><i />동탄</li>
            <li><i />일산</li>
            <li><i />의정부</li>
          </ul>
          <ul className={styles.rgGroup}>
            <li><i />부산</li>
            <li><i />대구</li>
            <li><i />대전</li>
            <li><i />청주</li>
            <li><i />광주</li>
            <li><i />전주</li>
            <li><i />춘천</li>
            <li><i />제주</li>
          </ul>
          <span className={cx("rgBadge", "anim", "aBadge")}>여러 지역을 한 번에 선택!</span>
        </div>
        <div className={cx("rgFilter", "anim", "aFade2")}>
          <span className={styles.rgReset}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4" /></svg>
            초기화
          </span>
          {" "}
          <span className={styles.rgChip} style={v({ "--k": 0 })}>강남<svg viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.3"><path d="m2 2 8 8M10 2l-8 8" /></svg></span>
          {" "}
          <span className={styles.rgChip} style={v({ "--k": 1 })}>천호<svg viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.3"><path d="m2 2 8 8M10 2l-8 8" /></svg></span>
          {" "}
          <span className={styles.rgDone}>필터 선택 완료</span>
        </div>
        <div className={cx("rgSort", "anim", "aFade3")}>
          <span className={styles.isOn}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 4h3v16H3zM9 9h3v11H9zM16 6v12m-3-3 3 3 3-3" /></svg>낮은가격</span>
          {" "}
          <span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="m12 7 1.5 3.2 3.5.4-2.6 2.4.7 3.4-3.1-1.8-3.1 1.8.7-3.4L7 10.6l3.5-.4z" />
            </svg>
            평점
          </span>
          {" "}
          <span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4m-4 2h8" /></svg>
            인기
          </span>
          {" "}
          <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M4 4h16v12H9l-5 4zM8 9h8M8 12h5" /></svg>후기</span>
        </div>
        <ul className={cx("hospList", "anim", "aFade3")}>
          <li className={styles.hosp}>
            <div className={styles.hospThumb}>A 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>A 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>30,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
          <li className={styles.hosp}>
            <div className={styles.hospThumb}>B 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>B 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>50,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
          <li className={styles.hosp}>
            <div className={styles.hospThumb}>C 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>C 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>60,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
        </ul>
      </div>
    ),
  },
  {
    tab: "browse",
    id: "s-browse-3",
    title: <>가장 합리적인 가격만 한눈에</>,
    lead: <><strong>낮은가격 · 평점 · 인기 · 후기</strong>{" 순으로"}<br />나에게 맞는 병원을 빠르게 찾아보세요</>,
    screen: (
      <div className={cx("mock", "mockRegion", "mockSort", "mockAnim")} aria-hidden="true">
        <div className={cx("rgSearch", "anim", "aFade")}>
          <span className={styles.rgInput}>시술, 병원 이름을 검색해보세요</span>
          {" "}
          <span className={styles.rgPick}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M12 21s-7-6.3-7-11.5A7 7 0 0 1 19 9.5C19 14.7 12 21 12 21z" />
              <circle cx="12" cy="9.5" r="2.6" />
            </svg>
            지역 선택
          </span>
        </div>
        <div className={cx("rgFilter", "anim", "aFade")}>
          <span className={styles.rgReset}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4" /></svg>
            초기화
          </span>
          {" "}
          <span className={styles.rgChip} style={v({ "--k": 0 })}>강남<svg viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.3"><path d="m2 2 8 8M10 2l-8 8" /></svg></span>
          {" "}
          <span className={styles.rgChip} style={v({ "--k": 1 })}>천호<svg viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.3"><path d="m2 2 8 8M10 2l-8 8" /></svg></span>
          {" "}
          <span className={styles.rgDone}>필터 선택 완료</span>
        </div>
        <div className={cx("sortBox", "anim", "aBox")}>
          <div className={styles.rgSort}>
            <span className={styles.isOn} style={v({ "--s": 0 })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 4h3v16H3zM9 9h3v11H9zM16 6v12m-3-3 3 3 3-3" /></svg>낮은가격</span>
            {" "}
            <span style={v({ "--s": 1 })}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="m12 7 1.5 3.2 3.5.4-2.6 2.4.7 3.4-3.1-1.8-3.1 1.8.7-3.4L7 10.6l3.5-.4z" />
              </svg>
              평점
            </span>
            {" "}
            <span style={v({ "--s": 2 })}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4m-4 2h8" /></svg>
              인기
            </span>
            {" "}
            <span style={v({ "--s": 3 })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M4 4h16v12H9l-5 4zM8 9h8M8 12h5" /></svg>후기</span>
          </div>
          <span className={cx("sortBadge", "anim", "aBadge")}>정렬 기준을 바꿔보세요!</span>
        </div>
        <ul className={cx("hospList", "anim", "aFade3")}>
          <li className={styles.hosp}>
            <div className={styles.hospThumb}>A 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>A 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>30,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
          <li className={styles.hosp}>
            <div className={styles.hospThumb}>B 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>B 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>50,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
          <li className={styles.hosp}>
            <div className={styles.hospThumb}>C 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>C 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>60,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
          <li className={styles.hosp}>
            <div className={styles.hospThumb}>D 병원</div>
            <div className={styles.hospBody}>
              <p className={styles.hospName}>D 병원</p>
              <p className={styles.hospAddr}>{"강남 \u00a0|\u00a0 서울 강남구 선릉로612(삼성동, 서울빌딩)"}</p>
              <p className={styles.hospItem}>관자 필러 1cc</p>
              <p className={styles.hospVat}>VAT 포함<s>정가</s></p>
              <p className={styles.hospPrice}>80,000<span>원</span></p>
            </div>
            <svg className={styles.hospStar} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </li>
        </ul>
      </div>
    ),
  },
  {
    tab: "browse",
    id: "s-browse-4",
    title: <>예약 전, 병원 정보를 꼼꼼하게</>,
    lead: <><strong>의료진 · 시술목록 · 시술후기</strong>와<br />진료시간을 미리 확인하세요</>,
    screen: (
      <div className={cx("mock", "mockClinic", "mockClinicTabs", "mockAnim")} aria-hidden="true">
        <div className={cx("ctTabsBox", "anim", "aBox")}>
          <div className={styles.ctTabs}>
            <span style={v({ "--s": 0 })}>홈</span>
            <span style={v({ "--s": 1 })}>의료진</span>
            <span style={v({ "--s": 2 })}>시술목록</span>
            <span style={v({ "--s": 3 })}>시술후기</span>
            <i className={styles.ctInk} />
          </div>
          <span className={cx("ctBadge", "anim", "aBadge")}>탭을 눌러 둘러보세요!</span>
        </div>
        <img className={cx("ctPhoto", "anim", "aFade2")} src={clinic.src} alt="" width="380" height="126" />
        <div className={cx("ctInfo", "anim", "aFade3")}>
          <p className={styles.ctName}>
            청담오라클피부과의원
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </p>
          <p className={styles.ctMeta}>
            <span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="m12 7 1.5 3.2 3.5.4-2.6 2.4.7 3.4-3.1-1.8-3.1 1.8.7-3.4L7 10.6l3.5-.4z" />
              </svg>
              <b>4.9</b>
              {"\u00a0/ 5.0"}
            </span>
            <span>
              <svg viewBox="0 0 24 24" fill="none" stroke="#e8a317" strokeWidth="1.6"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4m-4 2h8" /></svg>
              고객평가우수병원
            </span>
          </p>
          <p className={styles.ctHours}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M3 10h18M8 3v4M16 3v4m-7 8 2 2 4-4" />
            </svg>
            <b>진료중</b>
            10:00 ~ 21:00 (공휴일/일요일 휴무)
            <svg className={styles.ctChev} viewBox="0 0 24 24" fill="none" stroke="#222" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
          </p>
        </div>
        <h3 className={cx("ctQ", "anim", "aFade3")}>어떤 시술을 예약하시겠어요?</h3>
        <p className={cx("ctNote", "anim", "aFade3")}>시술에 대한 정보는 참고 사항이며, 병원 방문 시 개인의 상태에 따라 달라질 수 있어요</p>
        <ul className={styles.ctCards}>
          <li className={cx("anim", "aItem")} style={v({ "--i": 0 })}>
            <p>코어톡스 주름 (얼굴 전체)<span>1회</span></p>
            <p className={styles.ctPrice}><s>정가</s><b>50,000</b>원</p>
          </li>
          <li className={cx("anim", "aItem")} style={v({ "--i": 1 })}>
            <p>코어톡스 주름 (얼굴 전체)<span>2회</span></p>
            <p className={styles.ctPrice}><s>정가</s><b>60,000</b>원</p>
          </li>
          <li className={cx("anim", "aItem")} style={v({ "--i": 2 })}>
            <p>코어톡스 주름 (얼굴 전체)<span>3회</span></p>
            <p className={styles.ctPrice}><s>정가</s><b>70,000</b>원</p>
          </li>
        </ul>
      </div>
    ),
  },
  {
    tab: "book",
    id: "s-book-1",
    title: <>시술을 골라 예약하세요</>,
    lead: <><strong>병원 상세에서 원하는 시술을 고르고</strong><br /><strong>예약하기</strong>를 눌러주세요</>,
    screen: (
      <div className={cx("mock", "mockClinic", "mockClinicPick", "mockAnim")} aria-hidden="true">
        <div className={cx("ctTabsBox", "isPlain", "anim", "aFade")}><div className={styles.ctTabs}>
            <span style={v({ "--s": 0 })}>홈</span>
            <span style={v({ "--s": 1 })}>의료진</span>
            <span style={v({ "--s": 2 })}>시술목록</span>
            <span style={v({ "--s": 3 })}>시술후기</span>
            <i className={styles.ctInk} />
          </div></div>
        <img className={cx("ctPhoto", "anim", "aFade2")} src={clinic.src} alt="" width="380" height="126" />
        <div className={cx("ctInfo", "anim", "aFade3")}>
          <p className={styles.ctName}>
            청담오라클피부과의원
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
          </p>
          <p className={styles.ctMeta}>
            <span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="m12 7 1.5 3.2 3.5.4-2.6 2.4.7 3.4-3.1-1.8-3.1 1.8.7-3.4L7 10.6l3.5-.4z" />
              </svg>
              <b>4.9</b>
              {"\u00a0/ 5.0"}
            </span>
            <span>
              <svg viewBox="0 0 24 24" fill="none" stroke="#e8a317" strokeWidth="1.6"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4m-4 2h8" /></svg>
              고객평가우수병원
            </span>
          </p>
          <p className={styles.ctHours}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M3 10h18M8 3v4M16 3v4m-7 8 2 2 4-4" />
            </svg>
            <b>진료중</b>
            10:00 ~ 21:00 (공휴일/일요일 휴무)
            <svg className={styles.ctChev} viewBox="0 0 24 24" fill="none" stroke="#222" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
          </p>
        </div>
        <h3 className={cx("ctQ", "anim", "aFade3")}>어떤 시술을 예약하시겠어요?</h3>
        <p className={cx("ctNote", "anim", "aFade3")}>시술에 대한 정보는 참고 사항이며, 병원 방문 시 개인의 상태에 따라 달라질 수 있어요</p>
        <ul className={styles.ctCards}>
          <li className={cx("anim", "aItem", "isPick")} style={v({ "--i": 0 })}>
            <p>코어톡스 주름 (얼굴 전체)<span>1회</span></p>
            <p className={styles.ctPrice}><s>정가</s><b>50,000</b>원</p>
            <span className={cx("ctBadge", "pickBadge", "anim", "aBadge")}>원하는 시술을 선택하세요!</span>
          </li>
          <li className={cx("anim", "aItem")} style={v({ "--i": 1 })}>
            <p>코어톡스 주름 (얼굴 전체)<span>2회</span></p>
            <p className={styles.ctPrice}><s>정가</s><b>60,000</b>원</p>
          </li>
          <li className={cx("anim", "aItem")} style={v({ "--i": 2 })}>
            <p>코어톡스 주름 (얼굴 전체)<span>3회</span></p>
            <p className={styles.ctPrice}><s>정가</s><b>70,000</b>원</p>
          </li>
        </ul>
      </div>
    ),
  },
  {
    tab: "book",
    id: "s-book-2",
    title: <>날짜와 시간만 고르면 돼요</>,
    lead: <>{"복잡한 과정 없이 "}<strong>날짜와 시간</strong>을 선택하고<br /><strong>예약하기</strong>를 눌러주세요</>,
    screen: (
      <div className={cx("mock", "mockTime", "mockAnim")} aria-hidden="true">
        <div className={cx("tmSec", "anim", "aFade")}>
          <h3 className={styles.tmH}>예약을 진행해볼까요?</h3>
          <p className={styles.tmItem}>주름보톡스<span>×</span></p>
          <p className={styles.tmPrice}>[금액]원</p>
        </div>
        <div className={cx("tmSec", "anim", "aFade2")}>
          <h3 className={cx("tmH", "tmPlain")}>언제 방문하시겠어요?</h3>
          <p className={styles.tmMonth}><b>3월</b><span>4월</span></p>
          <div className={styles.tmWeek}><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span><span>일</span></div>
          <div className={styles.tmDates}>
            <span className={styles.isToday}>28<small>오늘</small></span>
            <span className={cx()}>29</span>
            <span className={cx()}>30</span>
            <span className={cx()}>31</span>
            <span className={cx()}>1</span>
            <span className={cx()}>2</span>
            <span className={styles.isOff}>3</span>
          </div>
        </div>
        <div className={cx("tmSec", "tmLast", "anim", "aFade3")}>
          <h3 className={cx("tmH", "tmPlain")}>예약 시간을 선택해주세요</h3>
          <p className={styles.tmMode}>예약 확정 방식</p>
          <p className={styles.tmModeNote}>병원에서 확인 후 일정이 확정돼요</p>
          <div className={cx("tmBox", "anim", "aBox")}>
            <span className={cx("tmBadge", "anim", "aBadge")}>원하는 시간을 선택하세요!</span>
            <div className={styles.tmSlots}>
              <span className={cx()}>10:00</span>
              <span className={styles.isPick}>10:30</span>
              <span className={cx()}>11:00</span>
              <span className={cx()}>11:30</span>
              <span className={cx()}>12:00</span>
              <span className={cx()}>12:30</span>
              <span className={cx()}>13:00</span>
              <span className={cx()}>13:30</span>
              <span className={cx()}>14:00</span>
              <span className={cx()}>14:30</span>
              <span className={cx()}>15:00</span>
              <span className={cx()}>15:30</span>
              <span className={cx()}>16:00</span>
              <span className={cx()}>16:30</span>
              <span className={cx()}>17:00</span>
              <span className={cx()}>17:30</span>
              <span className={cx()}>18:00</span>
              <span className={cx()}>19:30</span>
              <span className={cx()}>20:00</span>
              <span className={cx()}>20:30</span>
            </div>
          </div>
          <span className={styles.tmSubmit}>예약하기</span>
        </div>
      </div>
    ),
  },
  {
    tab: "book",
    id: "s-book-3",
    title: <>병원이 확인하면 알려드려요</>,
    lead: <>예약 요청 후 병원이 일정을 확인해요<br />{"평균 "}<strong>1~3시간</strong>{" 안에 알림으로 알려드려요"}</>,
    screen: (
      <div className={cx("mock", "mockDone", "mockAnim")} aria-hidden="true">
        <div className={styles.dnTop}>
          <p className={styles.dnBar}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 5-7 7 7 7" /></svg>이대로 예약을 진행할까요?</p>
          <p className={styles.dnTag}><span>시술예정</span><span>D-3</span></p>
          <p className={styles.dnNo}><span>예약번호</span>12345678</p>
        </div>
        <div className={styles.dnSheet}>
          <i className={styles.dnHandle} />
          {" "}
          <svg className={styles.dnCheck} viewBox="0 0 44 44">
            <circle cx="22" cy="22" r="21" fill="#AC1830" />
            <path d="m12.5 22.5 6.5 6.5 13-14" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h3 className={styles.dnTitle}>예약 요청이 접수되었어요!</h3>
          <p className={cx("dnText", "anim", "aFade3")}>원하시는 날짜와 시간으로 예약을 요청했어요<br />병원에 예약 가능 여부를 확인하고 있어요</p>
          <div className={cx("dnBox", "anim", "aBox")}>
            <span className={cx("dnBadge", "anim", "aBadge")}>알림을 꼭 확인하세요!</span>
            <div className={styles.dnPanel}>
              <p className={styles.dnPH}>예상 확인 시간</p>
              <p className={styles.dnPT}>평균 1~3시간 이내<br />(병원 상황에 따라 달라질 수 있어요)</p>
              <div className={styles.dnNote}>
                <p className={styles.dnNH}>알림을 꼭 확인해주세요!</p>
                <p className={styles.dnPT}>예약 진행 상황은 알림(푸시)으로 안내해드려요<br />알림을 허용해두시면 빠르게 확인하실 수 있어요</p>
              </div>
            </div>
          </div>
          <p className={cx("dnBtns", "anim", "aFade3")}><span className={styles.isFill}>확인했어요</span><span>내 예약 현황</span></p>
        </div>
      </div>
    ),
  },
  {
    tab: "pay",
    id: "s-pay-1",
    title: <>알림이 오면 결제하세요</>,
    lead: <><strong>결제를 진행해주세요</strong>{" 알림을 누르면"}<br />바로 결제 화면으로 이동해요</>,
    screen: (
      <div className={cx("mock", "mockPush", "mockAnim")} aria-hidden="true"><ul className={styles.ntList}>
          <li className={styles.nt} style={v({ "--i": 0 })}>
            <span className={styles.ntIcon}><img src={appIcon.src} alt="" width="48" height="48" /></span>
            <div className={styles.ntBody}>
              <p className={styles.ntApp}>서울미녀<span>지금</span></p>
              <p className={styles.ntTitle}>예약 요청이 접수되었어요!</p>
              <p className={styles.ntText}>원하시는 일정으로 병원에 예약 가능 여부를 확인하고 있어요</p>
            </div>
          </li>
          <li className={styles.nt} style={v({ "--i": 1 })}>
            <span className={styles.ntIcon}><img src={appIcon.src} alt="" width="48" height="48" /></span>
            <div className={styles.ntBody}>
              <p className={styles.ntApp}>서울미녀<span>지금</span></p>
              <p className={styles.ntTitle}>병원 확인 중이에요</p>
              <p className={styles.ntText}>병원과 예약 가능 여부를 확인하고 있어요<br />확인이 완료되면 알림으로 안내해드릴게요</p>
            </div>
          </li>
          <li className={cx("nt", "isPay")} style={v({ "--i": 2 })}>
            <span className={styles.ntIcon}><img src={appIcon.src} alt="" width="48" height="48" /></span>
            <div className={styles.ntBody}>
              <p className={styles.ntApp}>서울미녀<span>지금</span></p>
              <p className={styles.ntTitle}>결제를 진행해주세요!</p>
              <p className={styles.ntText}>병원에서 예약이 가능하다고 확인했어요<br />예약을 확정하려면 결제를 진행해주세요</p>
            </div>
            <span className={cx("ntBadge", "anim", "aBadge")}>결제 알림을 눌러주세요!</span>
          </li>
        </ul></div>
    ),
  },
  {
    tab: "pay",
    id: "s-pay-2",
    title: <>결제 수단을 고르고 결제!</>,
    lead: <><strong>카드 · 계좌이체 · 간편결제</strong>{" 중"}<br />편한 방법으로 결제하세요</>,
    screen: (
      <div className={cx("mock", "mockPay", "mockAnim")} aria-hidden="true">
        <h3 className={cx("pyH", "anim", "aFade")}>어떤 결제 수단을 이용하시겠어요?</h3>
        <div className={cx("pyBox", "anim", "aBox")}>
          <ul className={styles.pyMethods}>
            <li className={cx("anim", "aPm")} style={v({ "--i": 0 })}>계좌이체</li>
            <li className={cx("anim", "aPm", "isPick")} style={v({ "--i": 1 })}>신용/체크카드</li>
            <li className={cx("anim", "aPm")} style={v({ "--i": 2 })}><span className={styles.pyNpay}><i>N</i>pay</span></li>
            <li className={cx("anim", "aPm")} style={v({ "--i": 3 })}><span className={styles.pyKakao}>pay</span></li>
            <li className={cx("anim", "aPm")} style={v({ "--i": 4 })}><span className={styles.pyToss}>toss<em>pay</em></span></li>
          </ul>
          <span className={cx("pyBadge", "anim", "aBadge")}>결제 수단을 골라주세요!</span>
        </div>
        <p className={cx("pyInst", "anim", "aFade")}>신용카드 무이자 할부 안내<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 6 6 6-6 6" /></svg></p>
        <div className={cx("pyRest", "anim", "aFade3")}>
          <h3 className={cx("pyH", "pyH2")}>결제 금액을 확인해보세요</h3>
          <p className={styles.pyRow}><span>시술 금액</span><b>[금액]원</b></p>
          <p className={cx("pyRow", "pySub")}><span>할인</span><span>-[금액]원</span></p>
          <p className={cx("pyRow", "pySub")}><span>포인트 사용 금액</span><span>-[포인트]P</span></p>
          <p className={cx("pyRow", "pyTotal")}><span>총 결제 금액<small>(VAT포함)</small></span><b>[금액]원</b></p>
          <p className={styles.pyRefundH}>취소 및 환불 규정을 확인해주세요<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg></p>
          <div className={styles.pyRefund}>
            <p>방문 하루 전 오후 5시까지 앱에서 취소하면 100% 환불돼요<br />당일 취소는 병원에 직접 연락해 주세요</p>
            <p className={styles.pyAgree}><i />위 내용을 모두 확인했어요</p>
          </div>
          <p className={styles.pyFine}>서비스 이용에 관한 개인정보 수집 동의<br />개인정보 및 민감정보 수집 이용, 개인정보 제3자 제공 동의</p>
          <p className={styles.pyFine}>서울미녀는 고객 편의를 위해 예약·앱에서 결제 기능을 제공하며, 이 기능에 대해 의료기관으로부터 대가를 받지 않습니다. 거래의 당사자는 고객과 병원이며, 서울미녀는 이를 중개하지 않습니다. 위 내용을 확인하였으며, 결제에 동의합니다.</p>
          <p className={cx("pyRow", "pyTotal", "pyTotal2")}><span>총 결제 금액<small>(VAT포함)</small></span><b>[금액]원</b></p>
          <span className={styles.pyCta}>결제하기</span>
        </div>
      </div>
    ),
  },
  {
    tab: "pay",
    id: "s-pay-3",
    title: <>예약이 확정됐어요!</>,
    lead: <>{"결제가 끝나면 "}<strong>예약이 바로 확정</strong>돼요<br /><strong>마이페이지 › 내 예약</strong>에서 확인할 수 있어요</>,
    screen: (
      <div className={cx("mock", "mockBooked", "mockAnim")} aria-hidden="true">
        <span className={styles.bkCheck}><svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 12.5 4 4 8-9" /></svg></span>
        <h3 className={cx("bkH", "anim", "aFade")}>예약이 확정되었어요!</h3>
        <p className={cx("bkText", "anim", "aFade")}>결제가 완료되어 예약이 최종 확정되었습니다<br />예약 내역에서 상세 정보를 확인하세요</p>
        <div className={cx("bkPanel", "anim", "aBox")}>
          <p className={styles.bkPanelH}>예약 정보</p>
          <dl>
            <div className={cx("anim", "aItem")} style={v({ "--i": 0 })}>
              <dt>병원</dt>
              <dd>[병원명]</dd>
            </div>
            <div className={cx("anim", "aItem")} style={v({ "--i": 1 })}>
              <dt>시술</dt>
              <dd>[시술명]</dd>
            </div>
            <div className={cx("anim", "aItem")} style={v({ "--i": 2 })}>
              <dt>날짜/시간</dt>
              <dd>[날짜][시간]</dd>
            </div>
            <div className={cx("anim", "aItem")} style={v({ "--i": 3 })}>
              <dt>예약자</dt>
              <dd>[성함][전화번호]</dd>
            </div>
            <div className={cx("anim", "aItem")} style={v({ "--i": 4 })}>
              <dt>예약번호</dt>
              <dd>[예약번호]</dd>
            </div>
          </dl>
        </div>
        <div className={styles.bkBtnBox}><span className={styles.bkBtn}>예약 내역 보기</span>{" "}<span className={cx("bkBadge", "anim", "aBadge")}>예약 내역에서 확인하세요!</span></div>
      </div>
    ),
  },
  {
    tab: "review",
    id: "s-review-1",
    title: <>시술 후 후기를 남겨주세요</>,
    lead: <><strong>마이페이지 › 내가 작성한 후기</strong>의<br /><strong>작성가능</strong>{" 탭에서 바로 쓸 수 있어요."}</>,
    screen: (
      <div className={cx("mock", "mockReview", "mockAnim")} aria-hidden="true">
        <p className={cx("rvTabs", "anim", "aFade")}><span className={styles.isOn}>작성가능</span><span>작성완료</span></p>
        <ul className={styles.rvList}>
          <li className={cx("rv", "anim", "aItem")} style={v({ "--i": 0 })}>
            <div className={styles.rvThumb}>A 병원</div>
            <div className={styles.rvBody}>
              <p className={styles.rvHosp}>[병원명]</p>
              <p className={styles.rvName}>[시술명]</p>
              <p className={styles.rvMeta}><span>[지역]</span><span>[주소]</span></p>
              <p className={styles.rvMeta}><span>[원장명]</span><span>시술일[날짜]</span></p>
            </div>
            <div className={cx("rvCtaWrap", "isPick")}><span className={styles.rvCta}>후기를 작성해볼까요?</span><span className={cx("rvBadge", "anim", "aBadge")}>여기를 눌러 후기를 써보세요!</span></div>
          </li>
          <li className={cx("rv", "anim", "aItem")} style={v({ "--i": 1 })}>
            <div className={styles.rvThumb}>B 병원</div>
            <div className={styles.rvBody}>
              <p className={styles.rvHosp}>[병원명]</p>
              <p className={styles.rvName}>[시술명]</p>
              <p className={styles.rvMeta}><span>[지역]</span><span>[주소]</span></p>
              <p className={styles.rvMeta}><span>[원장명]</span><span>시술일[날짜]</span></p>
            </div>
            <div className={styles.rvCtaWrap}><span className={styles.rvCta}>후기를 작성해볼까요?</span></div>
          </li>
        </ul>
      </div>
    ),
  },
];

/** First-visit layer: the swipe hint and the store buttons (its two closing buttons are in Guide.tsx). */
export const COACH: ReactNode = (
  <>
    <div className={styles.coachHand} aria-hidden="true">
      <svg className={cx("coachArrow", "l")} viewBox="0 0 15 18"><path d="M0 8.66 15 0v17.32z" fill="#fff" /></svg>
      {" "}
      <img src={hand.src} alt="" width="142" height="142" />
      {" "}
      <svg className={cx("coachArrow", "r")} viewBox="0 0 15 18"><path d="M15 8.66 0 17.32V0z" fill="#fff" /></svg>
    </div>
    <p className={styles.coachTitle} id="coachTitle">화면을 좌우로 이동할 수 있어요</p>
    <p className={styles.coachDesc}>좌우로 움직여 서울미녀 이용 방법을 확인해 보세요</p>
    <div className={styles.coachStores}>
      <a className={styles.storeBadge} href="https://play.google.com/store/apps/details?id=com.celebhospital.patient&pcampaignid=web_share" target="_blank" rel="noopener noreferrer" aria-label="Google Play에서 서울미녀 앱 다운로드">
        <svg viewBox="0 0 40 44" aria-hidden="true">
          <path d="M2 2 23 22 2 42c-.7-.4-1-1.2-1-2.1V4.1C1 3.2 1.3 2.4 2 2z" fill="#00d7fe" />
          <path d="M30 15 23 22 2 2c.6-.4 1.5-.4 2.4.1z" fill="#00f076" />
          <path d="M30 29 4.4 41.9c-.9.5-1.8.5-2.4.1l21-20z" fill="#f63448" />
          <path d="M30 15l7.3 4.1c2.2 1.3 2.2 4.5 0 5.8L30 29l-7-7z" fill="#ffd400" />
        </svg>
        {" "}
        <span><small>GET IT ON</small><b>Google Play</b></span>
      </a>
      {" "}
      <a className={styles.storeBadge} href="https://apps.apple.com/kr/app/서울미녀/id6805706423" target="_blank" rel="noopener noreferrer" aria-label="App Store에서 서울미녀 앱 다운로드">
        <svg viewBox="0 0 384 512" fill="#fff" aria-hidden="true"><path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" /></svg>
        {" "}
        <span><small>Download on the</small><b>App Store</b></span>
      </a>
    </div>
    <i className={styles.coachSpacer} aria-hidden="true" />
  </>
);

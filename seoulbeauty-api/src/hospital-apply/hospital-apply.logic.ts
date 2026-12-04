/** Pure parts of the public hospital application form (병원 입점 신청서): the allowed choices, the checks and the SQL statements. */
import { likeEscape } from '../common/parse';

export const DEPARTMENTS = ['피부과', '성형외과', '피부과·성형외과', '치과', '기타'];
export const SIDO = [
  '서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시', '대전광역시', '울산광역시', '세종특별자치시', '경기도',
  '강원특별자치도', '충청북도', '충청남도', '전북특별자치도', '전라남도', '경상북도', '경상남도', '제주특별자치도',
];

export const SYSTEM_ERROR = '일시적인 오류로 신청을 접수하지 못했어요. 잠시 후 다시 시도해 주세요.';
export const RATE_ERROR = '잠시 후 다시 신청해 주세요. (짧은 시간에 너무 많이 신청했어요)';
export const DUPLICATE_ERROR: Record<string, string> = {
  pending: '이미 심사 중인 이메일이에요. 담당자 연락을 기다려 주세요.',
  approved: '이미 입점이 완료된 이메일이에요. 문의가 있으시면 담당자에게 연락해 주세요.',
};
/** The same address may apply this many times in ten minutes (rows already stored, whichever page stored them). */
export const MAX_PER_IP = 3;

export type ApplyField = 'hospitalName' | 'department' | 'sido' | 'addressDetail' | 'manager' | 'phone' | 'email' | 'memo' | 'privacyAgree';
export interface Application {
  hospitalName: string;
  department: string;
  sido: string;
  addressDetail: string;
  manager: string;
  /** 010-1234-5678 */
  phone: string;
  email: string;
  memo: string;
}
export type Parsed = { ok: true; value: Application } | { ok: false; field: ApplyField; message: string };
export interface Query { sql: string; values: unknown[] }

const PHONE = /^01[016789]-?\d{3,4}-?\d{4}$/;
/**
 * The address later receives the review mail: a local part of 1-64 plain characters whose dots stand alone and inside
 * (no leading, trailing or doubled dot), and a host with at least one dot. No spaces, control characters or brackets.
 */
const ATOM = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const EMAIL = new RegExp(`^(?=[^@]{1,64}@)${ATOM}(?:\\.${ATOM})*@`
  + '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$');
const chars = (s: string): number => Array.from(s).length;
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const bad = (field: ApplyField, message: string): Parsed => ({ ok: false, field, message });

/** The hidden "homepage" field: a person leaves it empty, so anything in it means a script filled the form. */
export function isBot(body: unknown): boolean {
  return isObject(body) && text(body.website) !== '';
}

/** 01012345678 / 010-1234-5678 / 0111234567 -> with hyphens; null when it is not a mobile number. */
export function formatPhone(raw: string): string | null {
  const compact = raw.replace(/\s/g, '');
  if (!PHONE.test(compact)) return null;
  const d = compact.replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

/** The checks run in the order of the form, the first failure is reported (field + the sentence shown to the applicant). */
export function parseApplication(body: unknown): Parsed {
  const b = isObject(body) ? body : {};
  const hospitalName = text(b.hospitalName);
  if (hospitalName === '' || chars(hospitalName) > 100) return bad('hospitalName', '병원명을 100자 이내로 입력해 주세요.');
  const department = text(b.department);
  if (!DEPARTMENTS.includes(department)) return bad('department', '진료과목을 선택해 주세요.');
  const sido = text(b.sido);
  if (!SIDO.includes(sido)) return bad('sido', '병원 지역(시/도)을 선택해 주세요.');
  const addressDetail = text(b.addressDetail);
  if (chars(addressDetail) > 200) return bad('addressDetail', '상세 주소는 200자 이내로 입력해 주세요.');
  const manager = text(b.manager);
  if (manager === '' || chars(manager) > 50) return bad('manager', '담당자 성함을 50자 이내로 입력해 주세요.');
  const phone = formatPhone(text(b.phone));
  if (phone === null) return bad('phone', '연락처를 010-0000-0000 형식으로 입력해 주세요.');
  const email = text(b.email);
  // When the application is approved the hospital's admin account is issued to this address, so it is required.
  if (email === '' || chars(email) > 150 || !EMAIL.test(email)) return bad('email', '이메일을 정확히 입력해 주세요. 승인 시 이 주소로 관리자 계정이 발급돼요.');
  const memo = text(b.memo);
  if (chars(memo) > 2000) return bad('memo', '문의 내용은 2000자 이내로 입력해 주세요.');
  if (b.privacyAgree !== true) return bad('privacyAgree', '개인정보 수집·이용에 동의해 주세요.');
  return { ok: true, value: { hospitalName, department, sido, addressDetail, manager, phone, email, memo } };
}

/** `applied_by` is varchar(50): "about_" + address + "_" + ten digits of unix time leaves 33 characters for the address. */
export const IP_MAX = 33;

/**
 * Only an address made of address characters is stored; an IPv4-mapped IPv6 address is stored as the IPv4 it is.
 * A longer (full IPv6) address is cut to what the column holds: the part that is kept still tells networks apart.
 */
export function cleanIp(raw: string): string {
  const ip = raw.trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
  return /^[0-9A-Fa-f:.]{2,45}$/.test(ip) ? ip.slice(0, IP_MAX) : '0.0.0.0';
}

/** `categories` must hold a JSON array (the column has a json_valid check); "피부과·성형외과" becomes two entries. */
export const categoriesJson = (department: string): string => JSON.stringify(department.split('·').map((s) => s.trim()).filter((s) => s !== ''));

/** applied_by = about_<ip>_<unix time>: the public form's mark, also what the per-address limit counts. */
export const appliedBy = (ip: string, now: Date = new Date()): string => `about_${ip}_${Math.floor(now.getTime() / 1000)}`;

export const recentByIpQuery = (ip: string): Query => ({
  sql: 'SELECT COUNT(*) AS n FROM gangnamunni_hospitals WHERE applied_by LIKE ? AND applied_at > DATE_SUB(NOW(), INTERVAL 10 MINUTE)',
  values: [`about\\_${likeEscape(ip)}\\_%`],
});

/** One e-mail = one hospital: an address that is waiting for review or already approved cannot apply again. */
export const duplicateQuery = (email: string): Query => ({
  sql: "SELECT status FROM gangnamunni_hospitals WHERE LOWER(email) = LOWER(?) AND status IN ('pending','approved') LIMIT 1",
  values: [email],
});

/** Stored as a hospital that waits for review (status 'pending', not active); the applicant's message goes to `description`. */
export const insertQuery = (a: Application, by: string): Query => ({
  sql: `INSERT INTO gangnamunni_hospitals
       (name, phone, contact_phone, email, contact_name, address, categories, description,
        applied_by, applied_at, status, is_active, ad_grade, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), 'pending', 0, 'none', 0, NOW())`,
  values: [a.hospitalName, a.phone, a.phone, a.email, a.manager, `${a.sido} ${a.addressDetail}`.trim(), categoriesJson(a.department), a.memo, by],
});

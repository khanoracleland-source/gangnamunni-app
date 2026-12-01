import { Query } from './hospitals.logic';

export const REVIEW_REASON_MAX = 1000;
export const REVIEWER_NAME_MAX = 100;

export type ReviewOutcome = 'approved' | 'rejected';
export type ParsedReject = { ok: true; reason: string } | { ok: false; fields: Record<string, string> };

/** Body of a rejection: { reason } - a non-empty text of at most 1000 characters after trimming. */
export function parseRejectBody(body: unknown): ParsedReject {
  const raw = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>).reason : undefined;
  if (typeof raw !== 'string') return { ok: false, fields: { reason: raw === undefined || raw === null ? 'required' : 'bad_format' } };
  const reason = raw.trim();
  if (reason === '') return { ok: false, fields: { reason: 'required' } };
  if ([...reason].length > REVIEW_REASON_MAX) return { ok: false, fields: { reason: 'too_long' } };
  return { ok: true, reason };
}

/** Who reviewed: the admin's name (else the login name), cut to the 100 characters of the column. */
export const reviewerName = (name: string | null | undefined, username: string | null | undefined): string => [...String(name || username || '')].slice(0, REVIEWER_NAME_MAX).join('');

/** The application row, locked for the rest of the transaction. */
export const lockApplicationQuery = (id: number): Query => ({ sql: 'SELECT id, status, name, email, contact_name FROM gangnamunni_hospitals WHERE id = ? LIMIT 1 FOR UPDATE', values: [id] });

export interface ApplicantRow {
  name?: unknown;
  email?: unknown;
  contact_name?: unknown;
}

const escapeHtml = (v: unknown): string => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** A usable address of the applicant: one line, one "@", no spaces or angle brackets; otherwise null (no mail is sent). */
export function applicantEmail(row: ApplicantRow): string | null {
  const email = typeof row.email === 'string' ? row.email.trim() : '';
  return email.length > 0 && email.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ? email : null;
}

/** The rejection mail: the reason is escaped and keeps its line breaks; the link leads back to the application form. */
export function rejectMail(row: ApplicantRow, reason: string, applyUrl: string): { subject: string; html: string } {
  const who = escapeHtml(row.contact_name || row.name);
  return {
    subject: '[서울미녀] 병원 등록 신청 반려 안내',
    html: `<h2>병원 등록 신청 반려 안내</h2>
<p>안녕하세요, <strong>${who}</strong>님.</p>
<p><strong>${escapeHtml(row.name)}</strong>의 입점 신청이 반려되었습니다.</p>
<div style="background:#fff3cd;padding:15px;border-radius:8px;margin:15px 0;"><strong>반려 사유:</strong><br>${escapeHtml(reason).replace(/\r?\n/g, '<br>')}</div>
<p>서류를 보완하신 후 재신청 가능합니다.</p>
<p><a href="${escapeHtml(applyUrl)}">재신청하기</a></p>
<p>감사합니다.<br>서울미녀 팀</p>`,
  };
}

/** Only a still pending application changes; the status is checked again in the statement itself. */
export const approveQuery = (id: number, reviewer: string): Query => ({
  sql: `UPDATE gangnamunni_hospitals SET status = 'approved', is_active = 1, ad_grade = 'none', reviewed_by = ?, reviewed_at = NOW(), updated_at = NOW() WHERE id = ? AND status = 'pending'`,
  values: [reviewer, id],
});

export const rejectQuery = (id: number, reason: string, reviewer: string): Query => ({
  sql: `UPDATE gangnamunni_hospitals SET status = 'rejected', is_active = 0, reject_reason = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = NOW(), updated_at = NOW() WHERE id = ? AND status = 'pending'`,
  values: [reason, reason, reviewer, id],
});

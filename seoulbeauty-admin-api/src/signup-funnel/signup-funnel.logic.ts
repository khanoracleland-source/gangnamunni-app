/** Sign-up funnel statistics: pure helpers (the SQL stays in the service, parametrised). */
export const STEP_LABELS: { step: number; key: string; label: string }[] = [
  { step: 1, key: 'page_enter', label: '회원가입 페이지 진입' },
  { step: 2, key: 'code_send', label: '이메일 입력 후 인증하기 클릭' },
  { step: 3, key: 'code_entered', label: '인증코드 6자리 입력' },
  { step: 4, key: 'submit_click', label: '비밀번호 입력 후 가입하기 클릭' },
  { step: 5, key: 'account_created', label: '약관 동의 후 가입 완료' },
];

export const RANGES = { today: 0, '7d': 6, '30d': 29 } as const;
export type RangeKey = keyof typeof RANGES;
export const PLATFORMS = ['all', 'web', 'app'] as const;
export type PlatformKey = (typeof PLATFORMS)[number];

export const rangeOf = (v: unknown): RangeKey => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(RANGES, v) ? (v as RangeKey) : '7d');
export const platformOf = (v: unknown): PlatformKey => (PLATFORMS.find((p) => p === v) ?? 'all');

export interface FunnelRow { step: number; platform: string; visitors: number }
export interface FunnelStep { step: number; key: string; label: string; visitors: number; /** share of step 1, 0..100 (1 decimal) */ ofStart: number; /** share lost since the previous step, 0..100 */ dropFromPrev: number }
/** platforms = visitors at step 1 per platform; completion = share of them that reached the last step (0..100) */
export interface FunnelStats { steps: FunnelStep[]; overall: number; platforms: { web: number; app: number }; completion: { web: number; app: number } }

const pct = (a: number, b: number): number => (b > 0 ? Math.round(Math.min(1, Math.max(0, a / b)) * 1000) / 10 : 0);

/** Rows are (step, platform, distinct visitors). A visitor counts once per step; counts never rise above the step before. */
export function buildFunnel(rows: FunnelRow[], platform: PlatformKey): FunnelStats {
  const by = (step: number, p?: string) => rows.filter((r) => r.step === step && (p ? r.platform === p : true)).reduce((s, r) => s + (Number(r.visitors) || 0), 0);
  const sel = (step: number) => (platform === 'all' ? by(step) : by(step, platform));
  const start = sel(1);
  let prev = start;
  const steps = STEP_LABELS.map((d) => {
    const raw = sel(d.step);
    const visitors = d.step === 1 ? raw : Math.min(raw, prev);
    const out: FunnelStep = { ...d, visitors, ofStart: pct(visitors, start), dropFromPrev: d.step === 1 ? 0 : Math.round((100 - pct(visitors, prev)) * 10) / 10 };
    if (d.step > 1 && prev === 0) out.dropFromPrev = 0;
    prev = visitors;
    return out;
  });
  const done = (p: string) => pct(Math.min(by(5, p), by(1, p)), by(1, p));
  return { steps, overall: steps[steps.length - 1].ofStart, platforms: { web: by(1, 'web'), app: by(1, 'app') }, completion: { web: done('web'), app: done('app') } };
}

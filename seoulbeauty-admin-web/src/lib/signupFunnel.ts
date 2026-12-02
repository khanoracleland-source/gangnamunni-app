// Sign-up funnel statistics: the shape the admin API answers (GET /v1/signup-funnel) and the one place that asks for it.
import { getJson } from "./api";
import type { ApiResult } from "./api";

export const FUNNEL_RANGES = ["today", "7d", "30d"] as const;
export type FunnelRange = (typeof FUNNEL_RANGES)[number];
export const FUNNEL_PLATFORMS = ["all", "web", "app"] as const;
export type FunnelPlatform = (typeof FUNNEL_PLATFORMS)[number];

export type FunnelStep = { step: number; key: string; label: string; visitors: number; ofStart: number; dropFromPrev: number };
export type FunnelStats = {
  range: FunnelRange;
  platform: FunnelPlatform;
  /** false: the log table is not installed / not granted yet (no data collected) */
  available: boolean;
  steps: FunnelStep[];
  overall: number;
  /** visitors at step 1 per platform */
  platforms: { web: number; app: number };
  /** share of those visitors that finished the sign-up, per platform (0..100) */
  completion: { web: number; app: number };
};

const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};
const obj = (v: unknown): Record<string, unknown> => (v !== null && typeof v === "object" ? (v as Record<string, unknown>) : {});

function parse(data: unknown, range: FunnelRange, platform: FunnelPlatform): FunnelStats | null {
  const d = obj(data);
  if (!Array.isArray(d.steps) || d.steps.length === 0) return null;
  const steps = d.steps.map((raw): FunnelStep => {
    const s = obj(raw);
    return { step: num(s.step), key: typeof s.key === "string" ? s.key : "", label: typeof s.label === "string" ? s.label : "", visitors: num(s.visitors), ofStart: num(s.ofStart), dropFromPrev: num(s.dropFromPrev) };
  });
  const p = obj(d.platforms);
  const c = obj(d.completion);
  return { range, platform, available: d.available !== false, steps, overall: num(d.overall), platforms: { web: num(p.web), app: num(p.app) }, completion: { web: num(c.web), app: num(c.app) } };
}

export async function fetchSignupFunnel(range: FunnelRange, platform: FunnelPlatform, signal?: AbortSignal): Promise<ApiResult<FunnelStats>> {
  const res = await getJson(`/v1/signup-funnel?range=${range}&platform=${platform}`, signal);
  if (!res.ok) return res;
  const stats = parse(res.data, range, platform);
  return stats ? { ok: true, data: stats } : { ok: false, status: 0 };
}

/** The step (2..5) that lost the largest share of the visitors of the step before it; null when nobody was lost. */
export function biggestDrop(steps: FunnelStep[]): FunnelStep | null {
  let best: FunnelStep | null = null;
  for (const s of steps) if (s.step > 1 && s.dropFromPrev > 0 && (best === null || s.dropFromPrev > best.dropFromPrev)) best = s;
  return best;
}

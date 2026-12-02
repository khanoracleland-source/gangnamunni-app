# Sign-up funnel (회원가입 단계 이탈 통계)

Anonymous log of the email sign-up page: a random browser id, the step, the platform. Three parts, each with its own switch/test.

| Part | Where | What | Switch | Test |
|---|---|---|---|---|
| 1. Write | `seoulbeauty-api/src/signup-funnel/` + `seoulbeauty-web/src/lib/signupFunnel.ts` | `POST /v1/analytics/signup-funnel` (always 204, never blocks sign-up) | API `SIGNUP_FUNNEL_ENABLED=1`, web `NEXT_PUBLIC_SIGNUP_FUNNEL=1` (build-time) | `seoulbeauty-api/test/signup-funnel.spec.ts` |
| 2. Read | `seoulbeauty-admin-api/src/signup-funnel/` + `seoulbeauty-admin-web/` page `/signup-funnel` | `GET /v1/signup-funnel?range=today\|7d\|30d&platform=all\|web\|app`, super admin only | `ADMIN_PANEL_ENABLED=1` | `signup-funnel.spec.ts` |
| 3. Retention | `seoulbeauty-admin-api/src/signup-funnel/signup-funnel.retention.service.ts` | removes rows older than 90 days (`SIGNUP_FUNNEL_KEEP_DAYS`, min 7) | `npm run signup-funnel-cleanup -- --dry-run` | `signup-funnel.retention.spec.ts` |

Server steps, in order (DB admin runs the SQL):
1. `seoulbeauty-api/deploy/sql/signup_funnel.sql` (table + INSERT grant for the public API)
2. `seoulbeauty-admin-api/deploy/sql/signup_funnel_grants.sql` (SELECT for the statistics, DELETE for retention)
3. API: `SIGNUP_FUNNEL_ENABLED=1`, restart. Web: `NEXT_PUBLIC_SIGNUP_FUNNEL=1`, rebuild, restart. Admin API/web: rebuild, restart.
4. Daily timer for part 3: `npm run signup-funnel-cleanup` in `seoulbeauty-admin-api` (try `--dry-run` first).

/** `npm run signup-funnel-cleanup -- --dry-run`: removes sign-up funnel log rows older than 90 days (SIGNUP_FUNNEL_KEEP_DAYS, at least 7). */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SignupFunnelRetentionService } from './signup-funnel/signup-funnel.retention.service';

async function main() {
  const dry = process.argv.includes('--dry-run');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const r = await app.get(SignupFunnelRetentionService).cleanup(Number(process.env.SIGNUP_FUNNEL_KEEP_DAYS || 90), dry);
    console.log(`${dry ? '[dry-run] would remove' : 'removed'}: ${r.rows} rows`);
  } finally { await app.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });

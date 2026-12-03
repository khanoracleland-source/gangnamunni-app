/** `npm run settlement-move [-- --day=YYYY-MM-DD] [-- --dry-run]`: the nightly A -> B move (run at 23:50 Seoul time by a timer). */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SettlementMoveService } from './payments/settlement.move.service';
import { parseDayArg } from './payments/settlement.logic';
import { settlementEnabled } from './admin-auth/admin.guard';

async function main() {
  if (!(process.env.ADMIN_PAYMENTS_ENABLED === '1' && settlementEnabled())) { console.log('skipped: ADMIN_PAYMENTS_ENABLED, ADMIN_PAYMENTS_FEES and ADMIN_SETTLEMENT must all be 1'); return; }
  const args = process.argv.slice(2);
  const day = parseDayArg(args);
  if (day === 'invalid') { console.error('invalid --day (use YYYY-MM-DD)'); process.exit(2); }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const r = await app.get(SettlementMoveService).run(day ?? undefined, { dryRun: args.includes('--dry-run') });
    if (r.skipped) { console.log(`skipped: another move is running (${r.skipped})`); return; }
    console.log(`${r.dryRun ? 'dry run ' : ''}${r.day}: candidates ${r.candidates}, moved ${r.moved}, blocked: no method ${r.blocked.no_method}, no rate ${r.blocked.no_rate}, nothing paid ${r.blocked.nothing_paid}${r.capped ? ', more remain (run again)' : ''}`);
  } finally { await app.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });

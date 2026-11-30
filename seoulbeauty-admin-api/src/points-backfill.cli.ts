/**
 * `npm run points-backfill -- --dry-run`: rebuilds the lots of every member from the ledger and, when the check is clean, sets lots_ready=1
 * (the settings screen then lets the expiry job and paying with points be switched on). Run it after points_engine.sql.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DB_RW, RwDbProvider } from './db/db.module';
import { backfillLots, ledgerBalanceMismatches } from './points/points.backfill';
import { LedgerPool } from './points/points.ledger';

async function main() {
  const dry = process.argv.includes('--dry-run');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const rw = (app.get<RwDbProvider>(DB_RW).get() as unknown as LedgerPool | null);
    if (!rw) { console.log('stopped: DB_RW_USER is not set'); process.exitCode = 1; return; }
    const r = await backfillLots(rw, { dryRun: dry });
    const ledgerBad = await ledgerBalanceMismatches(rw);
    console.log(`${dry ? '[dry-run] ' : ''}members: ${r.members}, rebuilt: ${r.rebuilt}, failed: ${r.failed.length}, lot/balance mismatches: ${r.mismatches.length}, ledger balance mismatches: ${ledgerBad.length}`);
    if (r.failed.length) console.log(`failed members: ${r.failed.slice(0, 20).join(', ')}`);
    if (r.mismatches.length) console.log(`mismatch examples: ${JSON.stringify(r.mismatches.slice(0, 5))}`);
    if (ledgerBad.length) console.log(`ledger mismatch members: ${ledgerBad.slice(0, 20).join(', ')}`);
    const clean = r.failed.length === 0 && r.mismatches.length === 0 && ledgerBad.length === 0;
    if (dry) { console.log(clean ? 'check is clean: run again without --dry-run' : 'check is NOT clean: lots_ready stays off'); return; }
    if (!clean) { console.log('check is NOT clean: lots_ready stays off'); process.exitCode = 1; return; }
    const conn = await rw.getConnection();
    try {
      await conn.query("INSERT INTO gangnamunni_point_settings (skey, sval) VALUES ('lots_ready', '1') ON DUPLICATE KEY UPDATE sval = '1'");
    } finally { conn.release(); }
    console.log('done: lots_ready=1');
  } finally { await app.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });

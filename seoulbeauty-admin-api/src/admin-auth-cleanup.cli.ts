/** `npm run auth-cleanup`: removes expired admin sessions and reset codes (run daily from cron). Needs the DELETE grants of deploy/sql/admin_sessions.sql. */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { cleanupAuthTables, CleanupPool } from './admin-auth/admin-auth-cleanup';
import { DB_RW, RwDbProvider } from './db/db.module';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const rw = app.get<RwDbProvider>(DB_RW).get() as unknown as CleanupPool | null;
    if (!rw) { console.log('stopped: DB_RW_USER is not set'); process.exitCode = 1; return; }
    const r = await cleanupAuthTables(rw);
    console.log(`removed: ${r.sessions} sessions, ${r.codes} reset codes`);
  } finally { await app.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });

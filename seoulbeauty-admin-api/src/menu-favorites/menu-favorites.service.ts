import { ConflictException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DB, Db, DB_RW, RwDbProvider } from '../db/db.module';
import { Query } from '../hospitals/hospitals.logic';
import { addQuery, DEFAULT_KEYS, initStateQuery, insertDefaultQuery, listQuery, MAX_FAVORITES, removeQuery, stateQuery, statsQuery, visibleKeys } from './menu-favorites.logic';

type Row = Record<string, unknown>;
const notReady = (e: unknown): boolean =>
  ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(String((e as { code?: string })?.code));

/** The signed-in admin's starred sidebar pages. The admin id comes from the session and never from the request. */
@Injectable()
export class MenuFavoritesService {
  private readonly log = new Logger('MenuFavorites');
  constructor(@Inject(DB) private readonly db: Db, @Inject(DB_RW) private readonly rw: RwDbProvider) {}

  private async rows(q: Query): Promise<Row[]> {
    try {
      const [rows] = (await this.db.query(q.sql, q.values)) as any;
      return Array.isArray(rows) ? rows : [];
    } catch (e) {
      if (notReady(e)) { this.log.warn(`favorites not ready: ${(e as Error).message}`); throw new ServiceUnavailableException({ error: 'not_ready' }); }
      throw e;
    }
  }

  /** Read only: an admin who never starred anything gets the defaults without anything being written. */
  async list(adminId: number): Promise<{ keys: string[] }> {
    const [stored, state] = await Promise.all([this.rows(listQuery(adminId)), this.rows(stateQuery(adminId))]);
    return { keys: visibleKeys(stored.map((r) => String(r.menu_key)), state.length > 0) };
  }

  /**
   * Stars the page if it is not starred, removes the star if it is. One short transaction on the writing pool.
   * An admin who has never been through the stars gets the defaults stored first (as the old admin does), so what they saw as starred is what is toggled.
   */
  async toggle(adminId: number, key: string): Promise<{ favorite: boolean; menuKey: string }> {
    const pool = this.rw.get();
    if (!pool) throw new ServiceUnavailableException({ error: 'write_unavailable' });
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [init] = (await conn.query(initStateQuery(adminId).sql, initStateQuery(adminId).values)) as any;
      if (Number(init?.affectedRows ?? 0) === 1) {
        let sort = 10;
        for (const k of DEFAULT_KEYS) {
          const q = insertDefaultQuery(adminId, k, sort);
          await conn.query(q.sql, q.values);
          sort += 10;
        }
      }
      const rm = removeQuery(adminId, key);
      const [removed] = (await conn.query(rm.sql, rm.values)) as any;
      if (Number(removed?.affectedRows ?? 0) > 0) {
        await conn.commit();
        return { favorite: false, menuKey: key };
      }
      const st = statsQuery(adminId);
      const [stats] = (await conn.query(st.sql, st.values)) as any;
      const row = Array.isArray(stats) ? stats[0] : undefined;
      if (Number(row?.n ?? 0) >= MAX_FAVORITES) throw new ConflictException({ error: 'too_many' });
      const add = addQuery(adminId, key, Number(row?.next_sort ?? 10) || 10);
      try {
        await conn.query(add.sql, add.values);
      } catch (e) {
        // a second tab starred the same page at the same moment: it is starred, which is what was asked
        if ((e as { code?: string })?.code !== 'ER_DUP_ENTRY') throw e;
      }
      await conn.commit();
      return { favorite: true, menuKey: key };
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      if (notReady(e)) { this.log.warn(`favorites write not ready: ${(e as Error).message}`); throw new ServiceUnavailableException({ error: 'not_ready' }); }
      throw e;
    } finally {
      conn.release();
    }
  }
}

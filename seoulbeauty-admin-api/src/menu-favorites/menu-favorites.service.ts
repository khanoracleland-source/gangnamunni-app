import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DB, Db } from '../db/db.module';
import { Query } from '../hospitals/hospitals.logic';
import { listQuery, stateQuery, visibleKeys } from './menu-favorites.logic';

type Row = Record<string, unknown>;
const notReady = (e: unknown): boolean =>
  ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(String((e as { code?: string })?.code));

/** The signed-in admin's starred sidebar pages. The admin id comes from the session and never from the request. */
@Injectable()
export class MenuFavoritesService {
  private readonly log = new Logger('MenuFavorites');
  constructor(@Inject(DB) private readonly db: Db) {}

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
}

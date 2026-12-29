import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import SUPABASE_STUBS from './supabaseStubs.sql?raw';

// Runs the real files in supabase/migrations against an in-memory Postgres,
// so the rules that live in the database can be tested without a project.
// Only what Supabase itself provides (auth, storage, roles) is stubbed.

const files = import.meta.glob<string>('../../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true });

export type Db = Awaited<ReturnType<typeof createDb>>;

async function migrate(upTo?: string) {
  const pg = await PGlite.create({ extensions: { pg_trgm } });
  await pg.exec(SUPABASE_STUBS);
  for (const [path, sql] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const name = path.split('/').pop()!;
    if (upTo && name > upTo) break;
    await pg.exec(sql).catch((e: Error) => {
      throw new Error(`${name}: ${e.message}`);
    });
  }
  return pg;
}

/** The finished database, made once per test file; each test then gets its own copy. */
let finished: Promise<PGlite> | undefined;

export async function createDb(opts: { upTo?: string } = {}) {
  const pg = opts.upTo ? await migrate(opts.upTo) : ((await (await (finished ??= migrate())).clone()) as PGlite);

  return {
    pg,
    /** Runs one statement the way a signed-in browser would: same role, same row rules. */
    async as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []): Promise<T[]> {
      return pg.transaction(async (tx) => {
        await tx.query(`select set_config('test.uid', $1, true)`, [uid]);
        await tx.exec('set local role authenticated');
        return (await tx.query<T>(sql, params)).rows;
      });
    },
    async addUser(meta: Record<string, string>, email: string): Promise<string> {
      const { rows } = await pg.query<{ id: string }>(
        'insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning id',
        [email, JSON.stringify(meta)],
      );
      return rows[0]!.id;
    },
  };
}

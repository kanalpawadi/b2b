import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

// Runs the real files in supabase/migrations against an in-memory Postgres,
// so the rules that live in the database can be tested without a project.
// Only what Supabase itself provides (auth, storage, roles) is stubbed.

const files = import.meta.glob<string>('../../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true });

const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema extensions;
  create schema auth;
  create schema storage;
  grant usage on schema public, extensions, auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text, phone text,
    raw_user_meta_data jsonb default '{}'::jsonb,
    raw_app_meta_data jsonb default '{}'::jsonb,
    email_confirmed_at timestamptz, phone_confirmed_at timestamptz,
    created_at timestamptz default now()
  );
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create publication supabase_realtime;
`;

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

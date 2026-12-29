// A stand-in for Supabase that runs on this computer, for trying the app
// without a project. The rules are real: every file in supabase/migrations is
// loaded into an in-memory Postgres, and each request runs with the same role
// and row rules as on the live site. Only sign-in, file storage and the small
// part of the REST API this app uses are imitated. Nothing is saved: each
// start begins again from the sample data.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);
const STUBS = new URL('../src/db/supabaseStubs.sql', import.meta.url);
const MAX_ROWS = 1000; // the live site's limit too

export async function openDatabase() {
  const pg = await PGlite.create({ extensions: { pg_trgm } });
  await pg.exec(readFileSync(STUBS, 'utf8'));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) await pg.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  return pg;
}

/** Runs `work` the way a browser signed in as `uid` would (null: signed out). */
export const asUser = (pg, uid, work) => pg.transaction(async (tx) => {
  await tx.query(`select set_config('test.uid', $1, true)`, [uid ?? '']);
  await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
  return work(tx);
});

const name = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw Object.assign(new Error(`Unexpected name "${s}"`), { code: 'PGRST100' });
  return `"${s}"`;
};

/** Calls a database function with named arguments. */
export async function callFunction(tx, fn, args = {}) {
  const { rows: [f] } = await tx.query(
    `select proretset, (select coalesce(json_object_agg(n, format_type(t, null)), '{}') from unnest(proargnames[1:pronargs], proargtypes::oid[]) a(n, t)) as types
     from pg_proc where pronamespace = 'public'::regnamespace and proname = $1`, [fn]);
  const used = Object.keys(args);
  if (!f || used.some((k) => !f.types[k])) throw Object.assign(new Error(`Could not find the function public.${fn}(${used.join(', ')})`), { code: 'PGRST202' });
  const call = `public.${name(fn)}(${used.map((k) => `${name(k)} => a.${name(k)}`).join(', ')})`;
  const from = used.length ? `json_to_record($1::json) as a(${used.map((k) => `${name(k)} ${f.types[k]}`).join(', ')}), lateral ${call} f` : `${call} f`;
  const { rows: [row] } = await tx.query(`select ${f.proretset ? `coalesce(jsonb_agg(f), '[]')` : 'to_jsonb(f)'} as r from ${from}`, used.length ? [JSON.stringify(args)] : []);
  return row?.r ?? null;
}

// ---------- the REST API ----------

/** "id, company:companies(id,name), packs:product_packs(*)" → a tree. */
function parseSelect(s) {
  let i = 0;
  const list = () => {
    const out = [];
    while (i < s.length && s[i] !== ')') {
      const word = /^[^,()]*/.exec(s.slice(i))[0];
      i += word.length;
      const [a, b] = word.trim().split(':');
      if (s[i] === '(') { i++; out.push({ as: a, table: b ?? a, children: list() }); i++; } else if (word.trim()) out.push({ as: a, column: b ?? a });
      if (s[i] === ',') i++;
    }
    return out;
  };
  return list();
}

function where(params, alias, values) {
  const one = (col, op, v) => {
    const c = `${alias}.${name(col)}`;
    const p = (x) => { values.push(x === 'true' ? true : x === 'false' ? false : x); return `$${values.length}`; };
    const ops = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
    if (ops[op]) return `${c} ${ops[op]} ${p(v)}`;
    if (op === 'is') return `${c} is ${{ null: 'null', true: 'true', false: 'false' }[v]}`;
    if (op === 'like' || op === 'ilike') return `${c}::text ${op} ${p(v)}`;
    if (op === 'in') return `${c} in (${v.slice(1, -1).split(',').map((x) => p(x.replace(/^"|"$/g, ''))).join(', ') || 'null'})`;
    throw Object.assign(new Error(`Filter "${op}" isn't imitated by the local server`), { code: 'PGRST100' });
  };
  const parts = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(k)) continue;
    if (k === 'or') {
      parts.push(`(${v.slice(1, -1).split(',').map((x) => { const [, col, op, val] = /^([^.]+)\.([^.]+)\.(.*)$/s.exec(x); return one(col, op, val); }).join(' or ')})`);
    } else {
      const [, not, op, val] = /^(not\.)?([a-z]+)\.(.*)$/s.exec(v);
      parts.push(not ? `not (${one(k, op, val)})` : one(k, op, val));
    }
  }
  return parts.length ? ` where ${parts.join(' and ')}` : '';
}

const links = { rows: null };
async function foreignKeys(tx) {
  links.rows ??= (await tx.query(`select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent, a.attname as col, b.attname as key
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace and cardinality(c.conkey) = 1`)).rows;
  return links.rows;
}

/** Each row as JSON, with the related rows the app asked for inside it. */
function rowJson(tree, table, alias, keys) {
  const bits = tree.map((n, i) => {
    if (!n.table) return n.column === '*' ? `to_jsonb(${alias})` : `jsonb_build_object('${name(n.as).slice(1, -1)}', ${alias}.${name(n.column)})`;
    const a = `${alias}${i}`;
    const up = keys.find((k) => k.child === table && k.parent === n.table);
    const down = keys.find((k) => k.child === n.table && k.parent === table);
    if (!up && !down) throw Object.assign(new Error(`No relationship between ${table} and ${n.table}`), { code: 'PGRST200' });
    const inner = rowJson(n.children, n.table, a, keys);
    const sql = up
      ? `(select ${inner} from public.${name(n.table)} ${a} where ${a}.${name(up.key)} = ${alias}.${name(up.col)})`
      : `(select coalesce(jsonb_agg(${inner}), '[]') from public.${name(n.table)} ${a} where ${a}.${name(down.col)} = ${alias}.${name(down.key)})`;
    return `jsonb_build_object('${name(n.as).slice(1, -1)}', ${sql})`;
  });
  return bits.join(' || ');
}

async function rest(tx, req, url, body, reply) {
  const [, , , table] = url.pathname.split('/');
  const params = url.searchParams;
  const values = [];
  const wantsRows = req.method === 'GET' || req.method === 'HEAD' || /return=representation/.test(req.headers.prefer ?? '');
  const tree = parseSelect(params.get('select') ?? '*');
  const keys = await foreignKeys(tx);
  const json = rowJson(tree, table, 't', keys);
  let rows = [];

  if (req.method === 'GET' || req.method === 'HEAD') {
    const cond = where(params, 't', values);
    const order = (params.get('order') ?? '').split(',').filter(Boolean).map((o) => {
      const [col, ...rest] = o.split('.');
      return `t.${name(col)}${rest.includes('desc') ? ' desc' : ''}${rest.includes('nullslast') ? ' nulls last' : rest.includes('nullsfirst') ? ' nulls first' : ''}`;
    }).join(', ');
    const limit = Math.min(MAX_ROWS, Number(params.get('limit') ?? MAX_ROWS));
    const offset = Number(params.get('offset') ?? 0);
    rows = (await tx.query(`select ${json} as r from public.${name(table)} t${cond}${order ? ` order by ${order}` : ''} limit ${limit} offset ${offset}`, values)).rows;
    if (/count=exact/.test(req.headers.prefer ?? '')) {
      const again = [];
      const { rows: [c] } = await tx.query(`select count(*)::int as n from public.${name(table)} t${where(params, 't', again)}`, again);
      reply.headers['content-range'] = `${rows.length ? `${offset}-${offset + rows.length - 1}` : '*'}/${c.n}`;
    }
  } else if (req.method === 'POST') {
    for (const record of [body].flat()) {
      const cols = Object.keys(record).map(name).join(', ');
      const { rows: r } = await tx.query(`insert into public.${name(table)} as t (${cols}) select ${cols} from json_populate_record(null::public.${name(table)}, $1::json)${wantsRows ? ` returning ${json} as r` : ''}`, [JSON.stringify(record)]);
      rows.push(...r);
    }
  } else if (req.method === 'PATCH') {
    values.push(JSON.stringify(body));
    const sets = Object.keys(body).map((k) => `${name(k)} = n.${name(k)}`).join(', ');
    const cond = where(params, 't', values);
    rows = (await tx.query(`update public.${name(table)} t set ${sets} from json_populate_record(null::public.${name(table)}, $1::json) n${cond}${wantsRows ? ` returning ${json} as r` : ''}`, values)).rows;
  } else if (req.method === 'DELETE') {
    rows = (await tx.query(`delete from public.${name(table)} t${where(params, 't', values)}${wantsRows ? ` returning ${json} as r` : ''}`, values)).rows;
  }

  if (!wantsRows) return null;
  const list = rows.map((r) => r.r);
  if ((req.headers.accept ?? '').includes('pgrst.object')) {
    if (list.length !== 1) throw Object.assign(new Error('Cannot coerce the result to a single JSON object'), { code: 'PGRST116', details: `The result contains ${list.length} rows` });
    return list[0];
  }
  return list;
}

// ---------- the web server ----------

const read = (req) => new Promise((done) => { const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => done(Buffer.concat(chunks))); });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** `passwords` maps an email to { id, password }, `files` a stored path to { type, data }. Listens on this computer only. */
export function serve(pg, { passwords, files }, port) {
  const session = async (id) => {
    const { rows: [u] } = await pg.query('select id, email, raw_user_meta_data as user_metadata, created_at, email_confirmed_at from auth.users where id = $1', [id]);
    if (!u) return null;
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const user = { ...u, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, identities: [] };
    return { access_token: `${b64({ alg: 'none' })}.${b64({ sub: id, exp: expires_at, role: 'authenticated' })}.local`, token_type: 'bearer', expires_in: 3600, expires_at, refresh_token: id, user };
  };

  const handle = async (req, url, reply) => {
    const path = url.pathname;
    const raw = await read(req);
    const isJson = (req.headers['content-type'] ?? '').includes('json');
    const body = isJson && raw.length ? JSON.parse(raw.toString()) : {};
    let uid = null;
    try { uid = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub ?? null; } catch { /* signed out */ }

    if (path === '/auth/v1/token') {
      const known = url.searchParams.get('grant_type') === 'refresh_token' ? { id: body.refresh_token } : passwords.get(String(body.email).toLowerCase());
      const s = known && (!known.password || known.password === body.password) ? await session(known.id) : null;
      if (!s) { reply.status = 400; return { code: 'invalid_credentials', message: 'Invalid login credentials' }; }
      return s;
    }
    if (path === '/auth/v1/signup') {
      const email = String(body.email).toLowerCase();
      if (passwords.has(email)) { reply.status = 422; return { code: 'user_already_exists', message: 'User already registered' }; }
      const { rows: [u] } = await pg.query('insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning id', [email, JSON.stringify(body.data ?? {})]);
      passwords.set(email, { id: u.id, password: body.password });
      return session(u.id); // no email to confirm here
    }
    if (path === '/auth/v1/user') { const s = uid && await session(uid); if (!s) { reply.status = 401; return { message: 'Not signed in' }; } return s.user; }
    if (path.startsWith('/auth/v1/')) return {};

    if (path.startsWith('/storage/v1/object/')) {
      const key = decodeURIComponent(path.slice('/storage/v1/object/'.length).replace(/^public\//, ''));
      if (req.method === 'GET') {
        const f = files.get(key);
        if (!f) { reply.status = 404; return { message: 'Not found' }; }
        reply.headers['content-type'] = f.type;
        return f.data;
      }
      const { rows: [me] } = await pg.query(`select 1 from public.profiles where id = $1 and role = 'admin' and status = 'active'`, [uid]);
      if (!me) { reply.status = 403; return { message: 'new row violates row-level security policy' }; }
      if (req.method === 'DELETE') { (body.prefixes ?? []).forEach((p) => files.delete(`${key}/${p}`)); return []; }
      // The app sends the file inside a form; take the part that is the image.
      const mark = /boundary=(.+)$/.exec(req.headers['content-type'] ?? '')?.[1];
      let data = raw, type = req.headers['content-type'];
      if (mark) {
        const at = raw.lastIndexOf('Content-Type: ');
        const start = raw.indexOf('\r\n\r\n', at) + 4;
        type = raw.subarray(at + 14, raw.indexOf('\r\n', at)).toString();
        data = raw.subarray(start, raw.lastIndexOf(`\r\n--${mark}`));
      }
      files.set(key, { type, data });
      return { Key: key, Id: randomUUID() };
    }

    if (path.startsWith('/rest/v1/rpc/')) {
      const args = req.method === 'GET' ? Object.fromEntries(url.searchParams) : body;
      return asUser(pg, uid, (tx) => callFunction(tx, path.split('/')[4], args));
    }
    if (path.startsWith('/rest/v1/')) return asUser(pg, uid, (tx) => rest(tx, req, url, body, reply));
    reply.status = 404;
    return { message: 'Not found' };
  };

  const server = createServer(async (req, res) => {
    const reply = { status: 200, headers: { 'content-type': 'application/json' } };
    const url = new URL(req.url, `http://localhost:${port}`);
    let out = null;
    if (req.method !== 'OPTIONS') {
      try {
        out = await handle(req, url, reply);
      } catch (e) {
        reply.status = e.code === 'PGRST116' ? 406 : e.code === '42501' ? 403 : e.code === '23505' ? 409 : e.code === 'PGRST202' ? 404 : 400;
        out = { code: e.code ?? 'XX000', message: e.message, details: e.details ?? e.detail ?? null, hint: e.hint ?? null };
        if (!e.code) console.error(e);
      }
    }
    res.writeHead(reply.status, {
      ...reply.headers, 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-methods': '*',
      'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*', 'access-control-expose-headers': '*',
    });
    res.end(req.method === 'HEAD' || out === null && req.method === 'OPTIONS' ? undefined : Buffer.isBuffer(out) ? out : JSON.stringify(out));
  });
  // Live updates aren't imitated; the app falls back to refreshing on its own.
  server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n'));
  return new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => done(server)); });
}

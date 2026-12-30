import { expect, it } from 'vitest';
import query from '../../../supabase/go-live/4-security.sql?raw';
import { openOffice } from './shopFixture';

it('the paste-ready security query runs again safely and reports every check as true', async () => {
  const o = await openOffice();
  const out = await o.db.pg.exec(query);
  const row = out.at(-1)!.rows[0] as Record<string, boolean>;
  expect(Object.keys(row)).toHaveLength(5);
  expect(Object.values(row).every((v) => v === true)).toBe(true);
}, 60_000);

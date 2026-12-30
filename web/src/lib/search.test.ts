import { expect, it, vi } from 'vitest';
import { searchTerm } from './search';
import { friendlyError } from './supabase';

it('takes the filter’s own symbols out of a search', () => {
  expect(searchTerm('  cotton   vest ')).toBe('cotton vest');
  expect(searchTerm('x%,role.eq.admin),or(id.gt.0')).toBe('x role.eq.admin or id.gt.0');
  expect(searchTerm('a"b\\c*d:e')).toBe('a b c d e');
  expect(searchTerm('शाह-12')).toBe('शाह-12');
  expect(searchTerm(undefined)).toBe('');
  expect(searchTerm('x'.repeat(500))).toHaveLength(80);
});

it('keeps the database’s inner words off the screen', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const e of [
    { code: '42P01', message: 'relation "public.secret" does not exist' }, { code: '42501', message: 'permission denied for table orders' },
    { code: '42501', message: 'new row violates row-level security policy for table "orders"' }, { code: '22P02', message: 'invalid input syntax for type uuid: "x"' },
    { code: 'PGRST202', message: 'Could not find the function public.x in the schema cache' },
  ]) expect(friendlyError(e)).toMatch(/didn’t work/);
  expect(log).toHaveBeenCalledTimes(5); // still there for whoever has to find the fault
  log.mockRestore();
  expect(friendlyError({ code: '42501', message: 'Only admins can add admins' })).toBe('Only admins can add admins');
  expect(friendlyError({ code: 'P0001', message: 'This order is already completed' })).toBe('This order is already completed');
  expect(friendlyError({ code: 'PGRST301', message: 'JWT expired' })).toMatch(/sign in again/);
});

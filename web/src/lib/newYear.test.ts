import { afterEach, expect, it, vi } from 'vitest';
import { greeted, greetingDue, newYear } from './newYear';

afterEach(() => vi.unstubAllGlobals());

it('greets from 1 to 7 January, by the clock in India', () => {
  expect(newYear(new Date('2026-12-31T18:29:00Z'))).toBeNull(); // 11:59 pm in India
  expect(newYear(new Date('2026-12-31T18:30:00Z'))).toBe(2027); // midnight
  expect(newYear(new Date('2027-01-07T18:29:00Z'))).toBe(2027);
  expect(newYear(new Date('2027-01-07T18:30:00Z'))).toBeNull();
  expect(newYear(new Date('2028-01-02T06:00:00Z'))).toBe(2028);
});

it('opens once, and stays away from email links', () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  const day = new Date('2027-01-01T06:00:00Z');
  expect(greetingDue('/reset-password', day)).toBeNull();
  expect(greetingDue('/auth/confirm', day)).toBeNull();
  expect(greetingDue('/', day)).toBe(2027);
  greeted(2027);
  expect(greetingDue('/', day)).toBeNull();
  expect(greetingDue('/', new Date('2028-01-01T06:00:00Z'))).toBe(2028);
});

import { expect, it } from 'vitest';
import { offsetFrom } from '../components/effects/scroll';
import { matches } from '../components/effects/Palette';

it('goes round the gallery the shorter way', () => {
  expect(offsetFrom(0, 0, 10)).toBe(0);
  expect(offsetFrom(9, 0, 10)).toBe(-1);
  expect(offsetFrom(0, 9, 10)).toBe(1);
  expect(offsetFrom(2, 22, 10)).toBe(0); // after dragging round twice
  expect(offsetFrom(0, -1, 10)).toBe(1);
});

it('finds a command by any of its words', () => {
  expect(matches('', 'Orders')).toBe(true);
  expect(matches('ord', 'Orders')).toBe(true);
  expect(matches('pune', 'Shah Stores', null, 'Pune')).toBe(true);
  expect(matches('xyz', 'Orders', undefined)).toBe(false);
});

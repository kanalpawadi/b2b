import { expect, it } from 'vitest';
import { fillsFrame } from './fit';

it('fills the frame unless that would cut into the garment', () => {
  const card = 4 / 5;
  expect(fillsFrame(3 / 4, card)).toBe(true); // a phone photo
  expect(fillsFrame(1, card)).toBe(false); // square: sleeves would be cut
  expect(fillsFrame(16 / 9, card)).toBe(false); // wide
  expect(fillsFrame(9 / 16, card)).toBe(false); // very tall
  expect(fillsFrame(3 / 4, 4 / 3)).toBe(false); // upright photo in the wide detail view
  expect(fillsFrame(NaN, card)).toBe(true);
});

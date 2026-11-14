import { describe, expect, it } from 'vitest';
import { sortSizes } from './sizes';

describe('sortSizes', () => {
  it('puts letters, then numbers, then the rest in increasing order', () => {
    expect(sortSizes(['Free Size', '95', 'XL', '80', 'S', '2XL', '100', 'M', '85 cm'])).toEqual(['S', 'M', 'XL', '2XL', '80', '85 cm', '95', '100', 'Free Size']);
  });
});

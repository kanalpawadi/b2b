import { describe, expect, it } from 'vitest';
import { garmentFor, GARMENTS, guessGarment } from './artwork';

describe('category drawings', () => {
  it.each([
    ['Vests', 'vest'], ['Gents Baniyan', 'vest'], ['Men’s Briefs', 'brief'], ['Underwear', 'brief'], ['Long Trunks', 'trunk'], ['Boxer Shorts', 'trunk'],
    ['Bras', 'bra'], ['Sports Bra', 'bra'], ['Ladies Panties', 'panty'], ['Ladies Cotton Briefs', 'panty'], ['Camisoles & Slips', 'slip'], ['Petticoat', 'slip'],
    ['Nighties', 'nighty'], ['Night Gown', 'nighty'], ['Night Suits', 'night_suit'], ['Nightwear', 'night_suit'], ['Pyjama sets', 'night_suit'], ['Thermal Vests', 'thermal'],
  ])('draws %s as a %s', (name, garment) => expect(guessGarment(name)).toBe(garment));

  it('has a drawing for names it doesn’t know', () => {
    for (const name of ['Handkerchiefs', 'Socks', '???', '', 'बनियान', 'Embroidered goods']) expect(guessGarment(name)).toBe('cloth');
  });

  it('uses the admin’s choice first, and ignores one it doesn’t know', () => {
    expect(garmentFor({ name: 'Vests', artwork: 'bra' })).toBe('bra');
    expect(garmentFor({ name: 'Vests', artwork: null })).toBe('vest');
    expect(garmentFor({ name: 'Vests', artwork: 'dragon' })).toBe('vest');
  });

  it('offers exactly the drawings the database accepts', () => {
    const [sql] = Object.values(import.meta.glob<string>('../../../supabase/migrations/20261230000100*.sql', { query: '?raw', import: 'default', eager: true }));
    const list = /artwork in\s*\(([^)]+)\)/.exec(sql!)![1]!.match(/'(\w+)'/g)!.map((s) => s.slice(1, -1));
    expect(list).toEqual([...GARMENTS]);
  });
});

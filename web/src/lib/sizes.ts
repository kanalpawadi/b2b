// Same order as public.sort_sizes() in the database: letter sizes (XS … 6XL)
// first, then numbers from small to large (80, 85, 90 cm…), then the rest.

const LETTERS = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', '5XL', '6XL'];
const ALIAS: Record<string, string> = { '2XL': 'XXL', '3XL': 'XXXL' };

function key(s: string): [number, number, number, string] {
  const k = s.replace(/\s+/g, '').toUpperCase();
  const letter = LETTERS.indexOf(ALIAS[k] ?? k);
  if (letter >= 0) return [0, 0, letter, s.toLowerCase()];
  const n = /^\d+(\.\d+)?/.exec(k);
  if (n) return [1, Number(n[0]), 0, s.toLowerCase()];
  return [2, 0, 0, s.toLowerCase()];
}

export function compareSizes(a: string, b: string): number {
  const x = key(a);
  const y = key(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  return x[3].localeCompare(y[3]);
}

export const sortSizes = (sizes: string[]): string[] => [...sizes].sort(compareSizes);

/** The year to greet, from 1 to 7 January in India, or null on any other day. */
export function newYear(now = new Date()): number | null {
  const [y, m, d] = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-').map(Number) as [number, number, number];
  return m === 1 && d <= 7 ? y : null;
}

const key = (year: number) => `msc.new-year.${year}`;

/** The greeting opens once on each device, and never on top of an email link that needs an answer. */
export function greetingDue(path: string, now = new Date()): number | null {
  const year = newYear(now);
  if (!year || path === '/reset-password' || path.startsWith('/auth/')) return null;
  try {
    return localStorage.getItem(key(year)) ? null : year;
  } catch {
    return null; // storage blocked: it would open on every visit
  }
}

export function greeted(year: number) {
  try {
    localStorage.setItem(key(year), '1');
  } catch {
    /* storage blocked */
  }
}

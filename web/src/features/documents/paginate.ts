/** Heights in CSS px of the parts of a document, measured before it is split into pages. */
export interface PartHeights {
  /** Letterhead and details: first page only. */
  top: number;
  /** The table's heading row, repeated on every page that has rows. */
  head: number;
  rows: number[];
  /** The total row, kept with the last item. */
  total: number;
  /** Notes, totals and signatures: last page only. */
  closing: number;
}

export interface PageSlice {
  from: number;
  /** One past the last row on this page. */
  to: number;
  first: boolean;
  total: boolean;
  closing: boolean;
}

/** Splits a document into pages without ever cutting a row in half. `room` is the space inside the margins. */
export function paginate(h: PartHeights, room: number): PageSlice[] {
  const pages: PageSlice[] = [];
  let from = 0;
  let used = h.top + h.head;
  const last = h.rows.length - 1;

  h.rows.forEach((row, i) => {
    const need = row + (i === last ? h.total : 0);
    if (used + need > room && i > from) {
      pages.push({ from, to: i, first: pages.length === 0, total: false, closing: false });
      from = i;
      used = h.head;
    }
    used += need;
  });

  const fits = used + h.closing <= room;
  pages.push({ from, to: h.rows.length, first: pages.length === 0, total: true, closing: fits });
  if (!fits) pages.push({ from: h.rows.length, to: h.rows.length, first: false, total: false, closing: true });
  return pages;
}

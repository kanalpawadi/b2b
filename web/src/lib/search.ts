/** What someone typed in a search box, made safe to put inside a database filter: the filter's own symbols become spaces. */
export const searchTerm = (raw: string | undefined): string =>
  (raw ?? '').slice(0, 80).replace(/[%*,()"\\:]/g, ' ').replace(/\s+/g, ' ').trim();

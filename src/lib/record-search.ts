/** Escape user input for a literal PostgREST ILIKE pattern inside an OR filter. */
export function literalSearchPattern(term: string): string {
  return JSON.stringify("%" + term.replace(/[\\%_*]/g, "\\$&") + "%");
}

export const RECORD_PAGE_SIZE = 50;

export function recordPageRange(page: number) {
  const safePage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const start = (safePage - 1) * RECORD_PAGE_SIZE;
  return { start, end: start + RECORD_PAGE_SIZE - 1 };
}

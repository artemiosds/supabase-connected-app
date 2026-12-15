/** Local presentation pagination; filtering and the full record set stay intact. */
export function paginateRows<T>(rows: readonly T[], requestedPage: number, pageSize: number) {
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : 25;
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const requested = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1;
  const page = Math.min(totalPages, Math.max(1, requested));
  const offset = (page - 1) * size;
  const visible = rows.slice(offset, offset + size);
  return {
    page,
    totalPages,
    rows: visible,
    start: visible.length ? offset + 1 : 0,
    end: offset + visible.length,
  };
}

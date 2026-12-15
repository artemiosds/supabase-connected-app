import { describe, expect, it } from "vitest";
import { paginateRows } from "./paginate-rows";

describe("paginação local", () => {
  it("preserva a ordem e permite acessar todos os registros", () => {
    const rows = Array.from({ length: 53 }, (_, index) => index + 1);
    const first = paginateRows(rows, 1, 25);
    const second = paginateRows(rows, 2, 25);
    const last = paginateRows(rows, 3, 25);
    expect([...first.rows, ...second.rows, ...last.rows]).toEqual(rows);
    expect(last.start).toBe(51);
    expect(last.end).toBe(53);
  });

  it("corrige a página após filtros, remoções e resultados vazios", () => {
    expect(paginateRows([1, 2], 9, 25)).toEqual({
      page: 1,
      totalPages: 1,
      rows: [1, 2],
      start: 1,
      end: 2,
    });
    expect(paginateRows([], 3, 25)).toEqual({
      page: 1,
      totalPages: 1,
      rows: [],
      start: 0,
      end: 0,
    });
  });
});

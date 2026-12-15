import { describe, expect, it } from "vitest";
import { literalSearchPattern, recordPageRange } from "./record-search";

describe("busca de registros no servidor", () => {
  it("protege delimitadores e curingas digitados", () => {
    expect(JSON.parse(literalSearchPattern('A%,_*"'))).toBe('%A\\%,\\_\\*"%');
    expect(JSON.parse(literalSearchPattern("material"))).toBe("%material%");
  });

  it("usa intervalos inclusivos, sem sobreposição", () => {
    expect(recordPageRange(1)).toEqual({ start: 0, end: 49 });
    expect(recordPageRange(2)).toEqual({ start: 50, end: 99 });
    expect(recordPageRange(3)).toEqual({ start: 100, end: 149 });
    expect(recordPageRange(-1)).toEqual({ start: 0, end: 49 });
  });
});

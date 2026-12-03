import { describe, expect, it } from "vitest";
import { filtrarBancosOficiais, type BancoBrasil } from "./brazil-banks";

const SAMPLE: BancoBrasil[] = [
  { ispb: "00000000", name: "BCO DO BRASIL S.A.", code: 1, fullName: "Banco do Brasil S.A." },
  {
    ispb: "00360305",
    name: "CAIXA ECONOMICA FEDERAL",
    code: 104,
    fullName: "Caixa Econômica Federal",
  },
  { ispb: "60746948", name: "BCO BRADESCO S.A.", code: 237, fullName: "Banco Bradesco S.A." },
];

describe("brazil-banks: filtro oficial por código COMPE, ISPB ou nome", () => {
  it("localiza código COMPE com zeros à esquerda ou nome", () => {
    expect(filtrarBancosOficiais(SAMPLE, "001").map((b) => b.code)).toEqual([1]);
    expect(filtrarBancosOficiais(SAMPLE, "caixa").map((b) => b.code)).toEqual([104]);
    expect(filtrarBancosOficiais(SAMPLE, "60746948").map((b) => b.code)).toEqual([237]);
  });
});

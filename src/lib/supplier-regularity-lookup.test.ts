import { describe, expect, it } from "vitest";
import {
  calcularCnpjMatriz,
  ehCnpjFilial,
  mapearSituacaoRfbParaStatus,
  mapearSituacaoTcuParaStatus,
} from "./supplier-regularity-lookup";

describe("supplier-regularity-lookup: mapeamento TCU / CNJ / CEIS / CNEP e RFB", () => {
  it("mapeia NADA_CONSTA para regular e CONSTA para irregular com alerta", () => {
    expect(mapearSituacaoTcuParaStatus("NADA_CONSTA")).toEqual({
      status: "regular",
      requiresAction: false,
    });
    expect(mapearSituacaoTcuParaStatus("CONSTA")).toEqual({
      status: "irregular",
      requiresAction: true,
    });
    expect(mapearSituacaoTcuParaStatus("INDISPONIVEL")).toEqual({
      status: "pending_review",
      requiresAction: true,
    });
  });

  it("mapeia situação cadastral da Receita Federal corretamente", () => {
    expect(mapearSituacaoRfbParaStatus("ATIVA")).toEqual({
      status: "regular",
      requiresAction: false,
    });
    expect(mapearSituacaoRfbParaStatus("INAPTA")).toEqual({
      status: "irregular",
      requiresAction: true,
    });
    expect(mapearSituacaoRfbParaStatus("BAIXADA")).toEqual({
      status: "irregular",
      requiresAction: true,
    });
  });

  it("identifica filial e calcula corretamente o CNPJ da Matriz correspondente", () => {
    // Matriz real: 00.000.000/0001-91 | Filial 0002 real do mesmo radical: 00.000.000/0002-72
    expect(ehCnpjFilial("00.000.000/0001-91")).toBe(false);
    expect(ehCnpjFilial("00.000.000/0002-72")).toBe(true);
    expect(calcularCnpjMatriz("00.000.000/0002-72")).toBe("00000000000191");
    expect(calcularCnpjMatriz("00.000.000/0001-91")).toBe("00000000000191");
    expect(calcularCnpjMatriz("123")).toBeNull();
  });
});

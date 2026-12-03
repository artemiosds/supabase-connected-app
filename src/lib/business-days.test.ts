import { describe, expect, it } from "vitest";
import { adicionarDiasUteis } from "./business-days";

describe("business-days: cálculo de prazo em dias úteis com feriados", () => {
  it("pula fins de semana normalmente sem feriados", () => {
    // 2026-12-03 é quinta-feira; +2 dias úteis = 2026-12-07 (segunda)
    expect(adicionarDiasUteis("2026-12-03", 2)).toBe("2026-12-07");
  });

  it("desconta feriados nacionais informados no conjunto", () => {
    const feriados = new Set(["2026-12-04", "2026-12-07"]);
    // Quinta 03/12 + 1 dia útil: pula 04 (feriado), 05 (sáb), 06 (dom), 07 (feriado) -> 08/12
    expect(adicionarDiasUteis("2026-12-03", 1, feriados)).toBe("2026-12-08");
  });

  it("retorna null para entrada inválida", () => {
    expect(adicionarDiasUteis("data-invalida", 5)).toBeNull();
    expect(adicionarDiasUteis("2026-12-03", 0)).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { baixarCsvItensCriticos, gerarCsvItensCriticos } from "@/lib/critical-items-csv-export";
import type { ItemCriticoSugerido } from "@/lib/stock-replenishment-helper";

const item: ItemCriticoSugerido = {
  id: "item-1",
  line_number: 1,
  description: "Luva de procedimento",
  specification: "Tamanho M",
  unit: "UN",
  quantity_total: 100,
  unit_value: 2.3456,
  percentualDisponivel: 15.5,
  nivel: "critico",
  quantidadeSugerida: 100,
  selecionado: true,
};

const cabecalho =
  '"Item";"Descrição";"Especificação";"Unidade";"Qtd Total";"Saldo Disponível (%)";"Nível";"Valor Unitário (R$)"';
const gerar = (itensCriticos: ItemCriticoSugerido[]) =>
  gerarCsvItensCriticos({ numeroContrato: "042/2026", itensCriticos });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CSV de itens críticos", () => {
  it("gera BOM UTF-8, cabeçalho de oito colunas e separador regional", () => {
    const csv = gerar([item]);
    expect(csv.startsWith("\uFEFF" + cabecalho + "\r\n")).toBe(true);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it("formata percentuais, níveis e valores numéricos em português", () => {
    const csv = gerar([
      item,
      { ...item, id: "item-2", line_number: 2, percentualDisponivel: 0, nivel: "esgotado" },
    ]);
    expect(csv).toContain('"15,5%";"Crítico";"2,3456"');
    expect(csv).toContain('"0,0%";"Esgotado";"2,3456"');
  });

  it("retorna somente o cabeçalho para uma lista vazia", () => {
    expect(gerar([])).toBe("\uFEFF" + cabecalho + "\r\n");
  });

  it("escapa aspas e separadores e neutraliza fórmulas em dados textuais", () => {
    const csv = gerar([
      { ...item, description: 'Luva "A"; Saúde', specification: "=1+1", unit: "@teste" },
    ]);
    expect(csv).toContain('"Luva ""A""; Saúde"');
    expect(csv).toContain('"\'=1+1"');
    expect(csv).toContain('"\'@teste"');
    expect(gerar([{ ...item, specification: null }])).toContain('"";"UN"');
  });

  it("dispara o download com nome sanitizado e conteúdo CSV", () => {
    const createObjectURL = vi.fn((_blob: Blob) => "blob:csv");
    const revokeObjectURL = vi.fn();
    const OriginalURL = URL;
    vi.stubGlobal(
      "URL",
      class extends OriginalURL {
        static override createObjectURL = createObjectURL;
        static override revokeObjectURL = revokeObjectURL;
      },
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe("itens-criticos-contrato-042-2026.csv");
      expect(this.href).toBe("blob:csv");
    });
    vi.useFakeTimers();
    try {
      baixarCsvItensCriticos({ numeroContrato: "042/2026", itensCriticos: [item] });
      expect(click).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0]?.[0];
      expect(blob?.type).toBe("text/csv;charset=utf-8");
      vi.runAllTimers();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:csv");
    } finally {
      vi.useRealTimers();
    }
  });
});

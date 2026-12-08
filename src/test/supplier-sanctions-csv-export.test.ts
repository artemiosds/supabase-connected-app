import { afterEach, describe, expect, it, vi } from "vitest";
import {
  baixarCsvHistoricoSancoes,
  gerarCsvHistoricoSancoes,
} from "@/lib/supplier-sanctions-csv-export";

const fornecedor = { legal_name: "Empresa Saúde", cnpj: "12.345.678/0001-90" };
const hojeIso = "2026-12-08";
const sancao = {
  id: "sancao-1",
  measure: "Advertência",
  reference_number: "PA-001/2026",
  legal_basis: "Art. 156",
  start_date: "2026-01-02",
  end_date: "2026-12-31",
  status: "active",
  reason: "Descumprimento de obrigação",
};
const cabecalho = [
  "Fornecedor",
  "CNPJ",
  "Medida Aplicada",
  "Ato/Processo",
  "Fundamento Legal",
  "Início Vigência",
  "Fim Vigência",
  "Situação",
  "Motivo Detalhado",
]
  .map((coluna) => `"${coluna}"`)
  .join(";");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CSV do histórico de sanções", () => {
  it("gera BOM UTF-8, separador regional e nove colunas na ordem solicitada", () => {
    const csv = gerarCsvHistoricoSancoes({ fornecedor, sancoes: [sancao], hojeIso });
    expect(csv.startsWith("\uFEFF" + cabecalho + "\r\n")).toBe(true);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"Empresa Saúde";"12.345.678/0001-90";"Advertência"');
  });

  it("formata datas e resolve situações vigentes, expiradas, revogadas e programadas", () => {
    const csv = gerarCsvHistoricoSancoes({
      fornecedor,
      hojeIso,
      sancoes: [
        sancao,
        { ...sancao, id: "2", end_date: "2026-12-07" },
        { ...sancao, id: "3", status: "revoked" },
        { ...sancao, id: "4", end_date: null },
        { ...sancao, id: "5", start_date: "2027-01-01", end_date: null },
        { ...sancao, id: "6", status: "completed" },
        { ...sancao, id: "7", end_date: hojeIso },
      ],
    });
    expect(csv).toContain('"02/01/2026";"31/12/2026";"Vigente"');
    expect(csv).toContain('"02/01/2026";"07/12/2026";"Expirada"');
    expect(csv).toContain('"02/01/2026";"31/12/2026";"Revogada"');
    expect(csv).toContain('"02/01/2026";"Indeterminado";"Vigente"');
    expect(csv).toContain('"01/01/2027";"Indeterminado";"Programada"');
    expect(csv).toContain('"02/01/2026";"31/12/2026";"Expirada"');
    expect(csv).toContain('"02/01/2026";"08/12/2026";"Vigente"');
  });

  it.each(["=1+1", "+1", "-1+1", "@SUM(A1:A2)", "  =1+1"])(
    "neutraliza fórmulas em fundamentos e motivos: %s",
    (valor) => {
      const csv = gerarCsvHistoricoSancoes({
        fornecedor,
        hojeIso,
        sancoes: [{ ...sancao, reason: valor, legal_basis: valor }],
      });
      expect(csv.split(`"'${valor}"`)).toHaveLength(3);
    },
  );

  it("escapa aspas, preserva separadores no texto e trata campos nulos", () => {
    const csv = gerarCsvHistoricoSancoes({
      fornecedor,
      hojeIso,
      sancoes: [
        {
          ...sancao,
          reason: 'Motivo "A"; revisão\nregistrada',
          legal_basis: null,
          reference_number: null,
        },
      ],
    });
    expect(csv).toContain('"Advertência";"";"";');
    expect(csv).toContain('"Motivo ""A""; revisão\nregistrada"');
  });

  it("gera somente o cabeçalho quando não há sanções", () => {
    expect(gerarCsvHistoricoSancoes({ fornecedor, sancoes: [], hojeIso })).toBe(
      "\uFEFF" + cabecalho + "\r\n",
    );
  });

  it("dispara download com CNPJ numérico ou nome sanitizado", () => {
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
    const nomes: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      nomes.push(this.download);
    });
    vi.useFakeTimers();
    try {
      baixarCsvHistoricoSancoes({ fornecedor, sancoes: [sancao], hojeIso });
      baixarCsvHistoricoSancoes({
        fornecedor: { legal_name: "Empresa Saúde / Norte", cnpj: "" },
        sancoes: [sancao],
        hojeIso,
      });
      expect(nomes).toEqual(["sancoes-12345678000190.csv", "sancoes-Empresa-Saude-Norte.csv"]);
      expect(createObjectURL.mock.calls[0]?.[0].type).toBe("text/csv;charset=utf-8");
      vi.runAllTimers();
      expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

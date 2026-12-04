import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  gerarPdfTermoFiscalizacaoBytes,
  gerarTextoEstruturadoLivroConsolidado,
  gerarTextoEstruturadoTermoFiscalizacao,
  type DadosTermoFiscalizacaoIndividual,
} from "./contract-inspections-pdf-helper";

vi.mock("@/lib/document-branding", async () => {
  const { DEFAULT_BRANDING } = await import("@/lib/docx-engine");
  return {
    carregarTimbradoSecretaria: vi.fn().mockResolvedValue({
      ...DEFAULT_BRANDING,
      orgao: "Secretaria Municipal de Saúde de Oriximiná",
    }),
  };
});

const SAMPLE_NOTIFICACAO: DadosTermoFiscalizacaoIndividual = {
  registroNumero: "NOT-2026/003",
  tipo: "notificacao",
  status: "aguardando_defesa",
  severidade: "critica",
  titulo: "Atraso na entrega de insulinas termolábeis",
  descricao:
    "Constatado atraso superior a 10 dias na entrega da parcela de insulina NPH prevista para a Farmácia Central.",
  dataOcorrencia: "2026-12-01",
  prazoDefesa: "2026-12-09",
  fiscalNome: "Carlos Eduardo Mendes",
  fiscalMatriculaOuCargo: "Fiscal Titular — MAT 1240",
  contratoNumero: "CT-042/2026",
  contratoObjeto: "Fornecimento contínuo de medicamentos e insulinas",
  fornecedorNome: "Distribuidora Norte Saúde Ltda",
  fornecedorCnpj: "12.345.678/0001-90",
  manifestacaoFornecedor: null,
  observacaoResolucao: null,
};

describe("contract-inspections-pdf-helper", () => {
  it("gera texto estruturado de notificação formal com prazo de defesa e advertência do Art. 156", () => {
    const texto = gerarTextoEstruturadoTermoFiscalizacao(SAMPLE_NOTIFICACAO);

    expect(texto).toContain("NOTIFICAÇÃO FORMAL DE FISCALIZAÇÃO CONTRATUAL");
    expect(texto).toContain("Art. 117");
    expect(texto).toContain("NOT-2026/003");
    expect(texto).toContain("09/12/2026");
    expect(texto).toContain("Art. 156 da Lei Federal nº 14.133/2021");
    expect(texto).toContain("Carlos Eduardo Mendes");
    expect(texto).toContain("Distribuidora Norte Saúde Ltda");
  });

  it("gera texto estruturado do Livro Consolidado com múltiplos registros e termo de encerramento", () => {
    const livroTexto = gerarTextoEstruturadoLivroConsolidado({
      contratoNumero: "CT-042/2026",
      contratoObjeto: "Fornecimento contínuo de medicamentos e insulinas",
      fornecedorNome: "Distribuidora Norte Saúde Ltda",
      fornecedorCnpj: "12.345.678/0001-90",
      fiscalTitularNome: "Carlos Eduardo Mendes",
      periodoVigencia: "01/01/2026 a 31/12/2026",
      registros: [
        SAMPLE_NOTIFICACAO,
        {
          ...SAMPLE_NOTIFICACAO,
          registroNumero: "VIS-2026/001",
          tipo: "vistoria",
          status: "encerrada",
          severidade: "informativa",
          titulo: "Vistoria inicial de recebimento no almoxarifado",
          descricao: "Instalações e entrega inicial dentro dos parâmetros.",
          prazoDefesa: null,
        },
      ],
    });

    expect(livroTexto).toContain("LIVRO ELETRÔNICO DE FISCALIZAÇÃO DO CONTRATO ADMINISTRATIVO");
    expect(livroTexto).toContain("Total de Lançamentos no Livro: 2");
    expect(livroTexto).toContain("NOT-2026/003");
    expect(livroTexto).toContain("VIS-2026/001");
    expect(livroTexto).toContain("TERMO DE ENCERRAMENTO E AUTENTICIDADE");
    expect(livroTexto).toContain("Art. 117, § 1º");
  });

  it("gera PDF válido em Uint8Array carregável pelo PDFDocument", async () => {
    const bytes = await gerarPdfTermoFiscalizacaoBytes(SAMPLE_NOTIFICACAO, {
      tenantId: "tenant-1",
      tenantName: "Secretaria Municipal de Saúde de Oriximiná",
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const pdfDoc = await PDFDocument.load(bytes);
    expect(pdfDoc.getPageCount()).toBeGreaterThan(0);
    expect(pdfDoc.getTitle()).toContain("NOT-2026/003");
  });
});

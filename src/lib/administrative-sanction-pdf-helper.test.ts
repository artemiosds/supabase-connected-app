import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  gerarPdfDespachoSancaoBytes,
  gerarTextoEstruturadoDespachoSancao,
  type DadosDespachoSancao,
} from "./administrative-sanction-pdf-helper";

vi.mock("@/lib/document-branding", async () => {
  const { DEFAULT_BRANDING } = await import("@/lib/docx-engine");
  return {
    carregarTimbradoSecretaria: vi.fn().mockResolvedValue({
      ...DEFAULT_BRANDING,
      orgao: "Secretaria Municipal de Saúde de Oriximiná",
    }),
  };
});

const SAMPLE_SANCTION: DadosDespachoSancao = {
  fornecedorNome: "Distribuidora Norte Saúde Ltda",
  fornecedorCnpj: "12.345.678/0001-90",
  processoNumero: "PA-2026/088",
  atoNumero: "DEC-015/2026",
  tipoSancao: "Multa Administrativa de 14,00% (R$ 28.000,00)",
  fundamentoLegal: "Art. 156, inciso II e § 3º da Lei Federal nº 14.133/2021",
  motivoDescricao:
    "Atraso injustificado na entrega de insumos hospitalares essenciais com risco de desabastecimento na rede municipal.",
  dataInicio: "2026-12-04",
  dataFim: "2027-12-04",
  status: "vigente",
  valorMulta: 28000,
  percentualMulta: 14,
  gravidade: "Média",
  autoridadeResponsavel: "Secretário Municipal de Saúde",
};

describe("administrative-sanction-pdf-helper", () => {
  it("gera texto estruturado com CNPJ, razão social, fundamentação legal e garantias do Art. 158", () => {
    const texto = gerarTextoEstruturadoDespachoSancao(SAMPLE_SANCTION);

    expect(texto).toContain("DESPACHO DECISÓRIO DE APLICAÇÃO DE PENALIDADE ADMINISTRATIVA");
    expect(texto).toContain("Distribuidora Norte Saúde Ltda");
    expect(texto).toContain("12.345.678/0001-90");
    expect(texto).toContain("Art. 156, inciso II e § 3º");
    expect(texto).toContain("Art. 158");
    expect(texto).toContain("15 (quinze) dias úteis");
    expect(texto).toContain("CEIS");
    expect(texto).toContain("CNEP");
  });

  it("gera buffer Uint8Array válido e carregável pelo PDFDocument", async () => {
    const bytes = await gerarPdfDespachoSancaoBytes(SAMPLE_SANCTION, {
      tenantId: "tenant-1",
      tenantName: "Secretaria Municipal de Saúde de Oriximiná",
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const pdfDoc = await PDFDocument.load(bytes);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdfDoc.getTitle()).toContain("Despacho Decisório de Sanção");
  });
});

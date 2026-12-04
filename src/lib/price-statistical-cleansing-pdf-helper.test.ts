import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { sanearCestaPrecos } from "./price-statistical-cleansing-helper";
import {
  gerarPdfCertidaoSaneamentoPrecosBytes,
  gerarTextoEstruturadoCertidaoSaneamentoPrecos,
  type DadosCertidaoSaneamentoPrecos,
} from "./price-statistical-cleansing-pdf-helper";

vi.mock("@/lib/document-branding", async () => {
  const { DEFAULT_BRANDING } = await import("@/lib/docx-engine");
  return {
    carregarTimbradoSecretaria: vi.fn().mockResolvedValue({
      ...DEFAULT_BRANDING,
      orgao: "Secretaria Municipal de Saúde de Oriximiná",
    }),
  };
});

function buildSampleCertidao(): DadosCertidaoSaneamentoPrecos {
  const resultado = sanearCestaPrecos([
    {
      id: "1",
      identificadorFonte: "BPS Ministério da Saúde",
      tipoFonte: "banco_precos_saude",
      precoUnitario: 10,
    },
    {
      id: "2",
      identificadorFonte: "PNCP Município Vizinho",
      tipoFonte: "painel_precos",
      precoUnitario: 11,
    },
    {
      id: "3",
      identificadorFonte: "Ata Estadual 012/2026",
      tipoFonte: "ata",
      precoUnitario: 10.5,
    },
    {
      id: "4",
      identificadorFonte: "Fornecedor Alfa",
      tipoFonte: "fornecedor",
      precoUnitario: 12,
    },
    {
      id: "5",
      identificadorFonte: "Fornecedor Beta (Sobrepreço)",
      tipoFonte: "fornecedor",
      precoUnitario: 95,
    },
  ]);

  return {
    processoNumero: "PE-022/2026",
    processoTitulo: "Aquisição de Medicamentos Atenção Básica",
    itemNumero: 1,
    itemDescricao: "Dipirona Sódica 500mg Comprimido",
    itemQuantidade: 5000,
    itemUnidade: "comprimido",
    resultado,
    responsavelNome: "Pregoeiro Oficial FMS",
    dataEmissao: "2026-12-04",
  };
}

describe("price-statistical-cleansing-pdf-helper", () => {
  it("gera texto estruturado refletindo o item, IQR, outliers e fundamentação no Art. 23 e IN 65/2021", () => {
    const texto = gerarTextoEstruturadoCertidaoSaneamentoPrecos(buildSampleCertidao());

    expect(texto).toContain("CERTIDÃO TÉCNICA DE ESTIMATIVA DE PREÇOS E SANEAMENTO ESTATÍSTICO");
    expect(texto).toContain("PE-022/2026");
    expect(texto).toContain("Dipirona Sódica 500mg Comprimido");
    expect(texto).toContain("OUTLIER SUPERIOR (EXPURGO)");
    expect(texto).toContain("MEDIANA SANEADA");
    expect(texto).toContain("10,75");
    expect(texto).toContain("Art. 23");
    expect(texto).toContain("IN SEGES/ME nº 65/2021");
    expect(texto).toContain("Pregoeiro Oficial FMS");
  });

  it("gera buffer Uint8Array válido carregável pelo PDFDocument", async () => {
    const bytes = await gerarPdfCertidaoSaneamentoPrecosBytes(buildSampleCertidao(), {
      tenantId: "tenant-1",
      tenantName: "Secretaria Municipal de Saúde de Oriximiná",
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const pdfDoc = await PDFDocument.load(bytes);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdfDoc.getTitle()).toContain("Certidão Técnica de Preços");
  });
});

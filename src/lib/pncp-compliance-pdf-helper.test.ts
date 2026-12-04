import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { diagnosticarConformidadeContratoPncp } from "./pncp-compliance-helper";
import {
  gerarPdfCertidaoConformidadePncpBytes,
  gerarTextoEstruturadoCertidaoConformidadePncp,
} from "./pncp-compliance-pdf-helper";

vi.mock("@/lib/document-branding", async () => {
  const { DEFAULT_BRANDING } = await import("@/lib/docx-engine");
  return {
    carregarTimbradoSecretaria: vi.fn().mockResolvedValue({
      ...DEFAULT_BRANDING,
      orgao: "Secretaria Municipal de Saúde de Oriximiná",
    }),
  };
});

describe("pncp-compliance-pdf-helper", () => {
  it("gera texto estruturado para contrato publicado com Número de Controle PNCP", () => {
    const diagnostico = diagnosticarConformidadeContratoPncp({
      contratoId: "ct-1",
      contratoNumero: "CT-042/2026",
      modalidade: "Pregão Eletrônico",
      instrumentoTipo: "contrato",
      dataAssinatura: "2026-11-02",
      numeroControlePncp: "1505304-2-000012/2026",
      dataPublicacaoPncp: "2026-11-05",
    });

    const texto = gerarTextoEstruturadoCertidaoConformidadePncp({
      tipo: "contrato",
      numero: "CT-042/2026",
      objeto: "Aquisição de medicamentos básicos",
      modalidade: "Pregão Eletrônico",
      instrumentoTipo: "contrato",
      dataAssinatura: "2026-11-02",
      pncpControlNumber: "1505304-2-000012/2026",
      pncpPublishedAt: "2026-11-05",
      pncpUrl: "https://pncp.gov.br/app/contratos/12",
      diagnostico,
      dataEmissao: "2026-12-04",
    });

    expect(texto).toContain("CERTIDÃO DE CONFORMIDADE E PUBLICIDADE NO PNCP");
    expect(texto).toContain("1505304-2-000012/2026");
    expect(texto).toContain("condição indispensável de eficácia jurídica");
    expect(texto).toContain("Art. 94");
  });

  it("gera texto estruturado para contrato em atraso crítico destacando suspensão de eficácia (§ 1º Art. 94)", () => {
    const diagnostico = diagnosticarConformidadeContratoPncp({
      contratoId: "ct-2",
      contratoNumero: "CT-099/2026",
      modalidade: "Dispensa",
      instrumentoTipo: "contrato",
      dataAssinatura: "2026-11-02",
      dataReferenciaISO: "2026-11-25",
    });

    const texto = gerarTextoEstruturadoCertidaoConformidadePncp({
      tipo: "contrato",
      numero: "CT-099/2026",
      objeto: "Insumos laboratoriais de urgência",
      modalidade: "Dispensa",
      instrumentoTipo: "contrato",
      dataAssinatura: "2026-11-02",
      diagnostico,
      dataEmissao: "2026-11-25",
    });

    expect(texto).toContain("ATRASADO_CRITICO");
    expect(texto).toContain("suspensão/risco de ineficácia jurídica");
    expect(texto).toContain("§ 1º da Lei Federal nº 14.133/2021");
  });

  it("gera PDF válido em Uint8Array carregável pelo PDFDocument", async () => {
    const diagnostico = diagnosticarConformidadeContratoPncp({
      contratoId: "ct-1",
      contratoNumero: "CT-042/2026",
      modalidade: "Pregão Eletrônico",
      dataAssinatura: "2026-11-02",
      numeroControlePncp: "1505304-2-000012/2026",
      dataPublicacaoPncp: "2026-11-05",
    });

    const bytes = await gerarPdfCertidaoConformidadePncpBytes(
      {
        tipo: "contrato",
        numero: "CT-042/2026",
        objeto: "Aquisição de medicamentos básicos",
        modalidade: "Pregão Eletrônico",
        dataAssinatura: "2026-11-02",
        pncpControlNumber: "1505304-2-000012/2026",
        pncpPublishedAt: "2026-11-05",
        diagnostico,
      },
      {
        tenantId: "tenant-1",
        tenantName: "Secretaria Municipal de Saúde de Oriximiná",
      },
    );

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const pdfDoc = await PDFDocument.load(bytes);
    expect(pdfDoc.getPageCount()).toBeGreaterThan(0);
    expect(pdfDoc.getTitle()).toContain("Certidão de Conformidade PNCP");
  });
});

import { describe, expect, it } from "vitest";
import {
  calcularDataLimitePublicacaoPncp,
  calcularDiasUteisRestantesPncp,
  diagnosticarConformidadeContratoPncp,
  diagnosticarConformidadeProcessoPncp,
  obterPrazoLegalPublicacaoDiasUteis,
  resumirConformidadeCarteiraPncp,
} from "./pncp-compliance-helper";

describe("pncp-compliance-helper", () => {
  it("aplica os prazos legais corretos por modalidade e instrumento (Art. 94)", () => {
    expect(obterPrazoLegalPublicacaoDiasUteis("Pregão Eletrônico")).toBe(20);
    expect(obterPrazoLegalPublicacaoDiasUteis("Concorrência")).toBe(20);
    expect(obterPrazoLegalPublicacaoDiasUteis("Dispensa de Licitação")).toBe(10);
    expect(obterPrazoLegalPublicacaoDiasUteis("Inexigibilidade")).toBe(10);
    expect(obterPrazoLegalPublicacaoDiasUteis("Pregão Eletrônico", "termo_aditivo")).toBe(10);
  });

  it("classifica contrato já publicado com número de controle PNCP como 'publicado'", () => {
    const diag = diagnosticarConformidadeContratoPncp({
      contratoId: "c1",
      contratoNumero: "CT-001/2026",
      modalidade: "Pregão Eletrônico",
      dataAssinatura: "2026-10-01",
      numeroControlePncp: "1505304-2-000012/2026",
      dataPublicacaoPncp: "2026-10-05",
    });

    expect(diag.status).toBe("publicado");
    expect(diag.badgeVariant).toBe("default");
    expect(diag.prazoLegalDiasUteis).toBe(20);
    expect(diag.mensagem).toContain("1505304-2-000012/2026");
  });

  it("classifica contrato sem data de assinatura como 'nao_iniciado'", () => {
    const diag = diagnosticarConformidadeContratoPncp({
      contratoId: "c2",
      contratoNumero: "CT-002/2026",
      modalidade: "Dispensa",
      dataAssinatura: null,
    });

    expect(diag.status).toBe("nao_iniciado");
    expect(diag.prazoLegalDiasUteis).toBe(10);
    expect(diag.dataLimitePublicacao).toBeNull();
  });

  it("classifica corretamente contrato 'em_prazo' com margem segura (> 3 dias úteis)", () => {
    // 2026-11-02 (segunda) + 20 dias úteis = 2026-11-30 (segunda)
    const limite = calcularDataLimitePublicacaoPncp("2026-11-02", 20);
    expect(limite).toBe("2026-11-30");

    const diag = diagnosticarConformidadeContratoPncp({
      contratoId: "c3",
      contratoNumero: "CT-003/2026",
      modalidade: "Pregão Eletrônico",
      dataAssinatura: "2026-11-02",
      dataReferenciaISO: "2026-11-10",
    });

    expect(diag.status).toBe("em_prazo");
    expect(diag.diasUteisRestantes).toBeGreaterThan(3);
    expect(diag.amparoLegal).toContain("Art. 94, I");
  });

  it("emite alerta 'atencao_prazo' quando faltam <= 3 dias úteis", () => {
    // Assinatura em 2026-11-02 (dispensa: 10 dias úteis -> limite 2026-11-16)
    const limite = calcularDataLimitePublicacaoPncp("2026-11-02", 10);
    expect(limite).toBe("2026-11-16");
    expect(calcularDiasUteisRestantesPncp("2026-11-16", "2026-11-12")).toBe(2);

    const diag = diagnosticarConformidadeContratoPncp({
      contratoId: "c4",
      contratoNumero: "CT-004/2026",
      modalidade: "Dispensa",
      dataAssinatura: "2026-11-02",
      dataReferenciaISO: "2026-11-12",
    });

    expect(diag.status).toBe("atencao_prazo");
    expect(diag.diasUteisRestantes).toBe(2);
    expect(diag.badgeVariant).toBe("secondary");
    expect(diag.amparoLegal).toContain("Art. 94, II");
  });

  it("identifica 'atrasado_critico' quando prazo legal expira com risco de ineficácia (Art. 94, § 1º)", () => {
    const diag = diagnosticarConformidadeContratoPncp({
      contratoId: "c5",
      contratoNumero: "CT-005/2026",
      modalidade: "Dispensa",
      dataAssinatura: "2026-11-02",
      dataReferenciaISO: "2026-11-20",
    });

    expect(diag.status).toBe("atrasado_critico");
    expect(diag.diasUteisRestantes).toBe(-4);
    expect(diag.badgeVariant).toBe("destructive");
    expect(diag.mensagem).toContain("Risco de ineficácia");
  });

  it("resume a carteira com contadores e taxa de conformidade percentual e avalia processo", () => {
    const carteira = [
      diagnosticarConformidadeContratoPncp({
        contratoId: "1",
        contratoNumero: "CT-1",
        modalidade: "Pregão",
        dataAssinatura: "2026-11-02",
        numeroControlePncp: "PNCP-1",
      }),
      diagnosticarConformidadeContratoPncp({
        contratoId: "2",
        contratoNumero: "CT-2",
        modalidade: "Pregão",
        dataAssinatura: "2026-11-02",
        dataReferenciaISO: "2026-11-10",
      }),
      diagnosticarConformidadeContratoPncp({
        contratoId: "3",
        contratoNumero: "CT-3",
        modalidade: "Dispensa",
        dataAssinatura: "2026-11-02",
        dataReferenciaISO: "2026-11-12",
      }),
      diagnosticarConformidadeContratoPncp({
        contratoId: "4",
        contratoNumero: "CT-4",
        modalidade: "Dispensa",
        dataAssinatura: "2026-11-02",
        dataReferenciaISO: "2026-11-20",
      }),
    ];

    const resumo = resumirConformidadeCarteiraPncp(carteira);
    expect(resumo).toEqual({
      total: 4,
      publicados: 1,
      emPrazo: 1,
      atencaoPrazo: 1,
      atrasadosCriticos: 1,
      taxaConformidadePercentual: 50,
    });

    const proc = diagnosticarConformidadeProcessoPncp({
      processoId: "p1",
      processoNumero: "PE-001/2026",
      modalidade: "Pregão Eletrônico",
      estagio: "edital_publicado",
      numeroControlePncp: "PNCP-ED-1",
    });
    expect(proc.publicado).toBe(true);
    expect(proc.amparoLegal).toContain("Art. 54");
  });
});

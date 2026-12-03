import { describe, expect, it } from "vitest";
import { calcularScoreRiscoFornecedor, detectarSociosCompartilhados } from "./supplier-risk";

describe("supplier-risk: score de risco e due diligence de fornecedores", () => {
  it("atribui risco baixo (score >= 80) para empresa ativa sem impedimentos", () => {
    const res = calcularScoreRiscoFornecedor({
      situacaoCadastral: "ATIVA",
      dataAbertura: "2018-03-10",
      capitalSocial: 500000,
      valorReferenciaContrato: 120000,
      sicafHabilitado: true,
      sancoesVigentes: 0,
      regularidadesIrregulares: 0,
      dataReferenciaIso: "2026-12-03",
    });

    expect(res.score).toBe(100);
    expect(res.nivel).toBe("baixo");
    expect(res.recomendacao).toBe("aprovar");
  });

  it("classifica como crítico/recusar quando há sanção vigente ou irregularidade oficial", () => {
    const res = calcularScoreRiscoFornecedor({
      situacaoCadastral: "INAPTA",
      sancoesVigentes: 1,
      regularidadesIrregulares: 1,
    });

    expect(res.score).toBeLessThan(30);
    expect(res.nivel).toBe("critico");
    expect(res.recomendacao).toBe("recusar");
  });

  it("detecta sócios compartilhados entre fornecedores distintos ignorando nomes mascarados", () => {
    const achados = detectarSociosCompartilhados(
      [{ name: "João Pedro da Silva" }, { name: "L*** A****** D* S****" }],
      [
        {
          legal_name: "CONCORRENTE BETA LTDA",
          cnpj: "22333444000155",
          socios: [{ name: "JOAO PEDRO DA SILVA" }],
        },
      ],
    );

    expect(achados).toHaveLength(1);
    expect(achados[0]?.fornecedor).toBe("CONCORRENTE BETA LTDA");
  });
});

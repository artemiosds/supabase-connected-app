import { describe, expect, it } from "vitest";
import {
  calcularDosimetriaSancao,
  formatarMoeda,
  validarLimitesLegaisSancao,
} from "./administrative-sanction-dosimetry-helper";

describe("administrative-sanction-dosimetry-helper", () => {
  it("respeita o piso de 0,5% e o teto de 30,0% na multa mesmo com múltiplos atenuantes ou agravantes", () => {
    const piso = calcularDosimetriaSancao({
      sanctionType: "multa",
      contractValue: 100000,
      severity: "leve",
      mitigatingFactors: [
        "reparacao_integral_dano",
        "programa_integridade_ativo",
        "cooperacao_processual",
        "primariedade",
      ],
      aggravatingFactors: [],
    });

    expect(piso.suggestedFinePercentage).toBe(0.5);
    expect(piso.suggestedFineValue).toBe(500);
    expect(piso.warnings.some((w) => w.includes("piso legal de 0,5%"))).toBe(true);

    const teto = calcularDosimetriaSancao({
      sanctionType: "multa",
      contractValue: 200000,
      severity: "gravissima",
      mitigatingFactors: [],
      aggravatingFactors: [
        "reincidencia_especifica",
        "dolo_ou_ma_fe",
        "dano_erario_relevante",
        "impacto_saude_desabastecimento",
        "resistencia_injustificada",
      ],
    });

    expect(teto.suggestedFinePercentage).toBe(30);
    expect(teto.suggestedFineValue).toBe(60000);
    expect(teto.warnings.some((w) => w.includes("teto legal de 30,0%"))).toBe(true);
  });

  it("aplica atenuante de reparação integral reduzindo o percentual base", () => {
    const semAtenuante = calcularDosimetriaSancao({
      sanctionType: "multa",
      contractValue: 100000,
      severity: "grave",
      mitigatingFactors: [],
      aggravatingFactors: [],
    });

    const comReparacao = calcularDosimetriaSancao({
      sanctionType: "multa",
      contractValue: 100000,
      severity: "grave",
      mitigatingFactors: ["reparacao_integral_dano"],
      aggravatingFactors: [],
    });

    expect(comReparacao.suggestedFinePercentage).toBeLessThan(semAtenuante.suggestedFinePercentage);
    expect(comReparacao.netAdjustmentPercentage).toBe(-3.5);
    expect(comReparacao.suggestedFineValue).toBe(11500);
  });

  it("eleva gravidade e emite aviso quando há impacto na saúde pública com desabastecimento", () => {
    const resultado = calcularDosimetriaSancao({
      sanctionType: "multa",
      contractValue: 50000,
      severity: "media",
      mitigatingFactors: [],
      aggravatingFactors: ["impacto_saude_desabastecimento"],
    });

    expect(resultado.netAdjustmentPercentage).toBe(6);
    expect(resultado.suggestedFinePercentage).toBe(14);
    expect(resultado.suggestedFineValue).toBe(7000);
    expect(resultado.warnings).toContain(
      "Infração de saúde com risco de desabastecimento considerada agravante relevante na dosimetria.",
    );
  });

  it("valida os limites legais de tempo para impedimento (máx 36m) e inidoneidade (36m a 72m)", () => {
    expect(validarLimitesLegaisSancao("impedimento_licitar", 10, 24).valid).toBe(true);
    const impInvalido = validarLimitesLegaisSancao("impedimento_licitar", 10, 48);
    expect(impInvalido.valid).toBe(false);
    expect(impInvalido.errors[0]).toContain("36 meses");

    expect(validarLimitesLegaisSancao("declaracao_inidoneidade", 20, 48).valid).toBe(true);
    const inidAbaixo = validarLimitesLegaisSancao("declaracao_inidoneidade", 20, 24);
    expect(inidAbaixo.valid).toBe(false);

    const inidAcima = validarLimitesLegaisSancao("declaracao_inidoneidade", 20, 80);
    expect(inidAcima.valid).toBe(false);

    const clampImpedimento = calcularDosimetriaSancao({
      sanctionType: "impedimento_licitar",
      contractValue: 100000,
      severity: "gravissima",
      mitigatingFactors: [],
      aggravatingFactors: ["reincidencia_especifica"],
    });
    expect(clampImpedimento.suggestedPeriodMonths).toBe(36);

    const clampInidoneidade = calcularDosimetriaSancao({
      sanctionType: "declaracao_inidoneidade",
      contractValue: 100000,
      severity: "leve",
      mitigatingFactors: ["reparacao_integral_dano", "primariedade"],
      aggravatingFactors: [],
    });
    expect(clampInidoneidade.suggestedPeriodMonths).toBe(36);
  });

  it("gera minuta técnica com referências ao Art. 156 da Lei 14.133/2021 e formata moeda BRL", () => {
    expect(formatarMoeda(12345.67)).toContain("12.345,67");

    const res = calcularDosimetriaSancao({
      sanctionType: "impedimento_licitar",
      contractValue: 150000,
      severity: "grave",
      mitigatingFactors: ["cooperacao_processual"],
      aggravatingFactors: ["impacto_saude_desabastecimento"],
    });

    expect(res.legalBasis).toContain("Art. 156, inciso III e § 4º");
    expect(res.legalBasis).toContain("14.133/2021");
    expect(res.technicalOpinionDraft).toContain("DOSIMETRIA SANCIONATÓRIA");
    expect(res.technicalOpinionDraft).toContain("Art. 156");
    expect(res.technicalOpinionDraft).toContain("14.133/2021");
    expect(res.technicalOpinionDraft).toContain("Prazo sugerido da restrição");
  });
});

import { describe, expect, it } from "vitest";
import {
  buildGuidedEffects,
  guidedAmendmentPreview,
  validateGuidedAmendment,
  type GuidedAmendmentInput,
} from "@/lib/guided-amendment";

const contrato = {
  status: "vigente",
  instrument_type: "contrato",
  start_date: "2026-01-01",
  end_date: "2026-12-31",
  total_value: 100_000,
};

function input(parcial: Partial<GuidedAmendmentInput> = {}): GuidedAmendmentInput {
  return {
    numero: "1º Termo Aditivo",
    efeitosSelecionados: ["prorrogacao"],
    novaData: "2027-12-31",
    valores: {},
    modos: {},
    justificativa: "Continuidade do serviço essencial no município.",
    dataAssinatura: "2026-12-29",
    isReforma: false,
    supressaoConsensual: false,
    ...parcial,
  };
}

describe("buildGuidedEffects", () => {
  it("prorrogação vira efeito com nova data e sem variação", () => {
    expect(buildGuidedEffects(input(), contrato.total_value)).toEqual([
      { kind: "prorrogacao", value_change: null, new_end_date: "2027-12-31" },
    ]);
  });

  it("acréscimo em percentual incide sobre o valor vigente", () => {
    const effects = buildGuidedEffects(
      input({
        efeitosSelecionados: ["acrescimo"],
        valores: { acrescimo: "10" },
        modos: { acrescimo: "percentual" },
      }),
      contrato.total_value,
    );
    expect(effects).toEqual([{ kind: "acrescimo", value_change: 10_000, new_end_date: null }]);
  });

  it("supressão em reais entra negativa e composto combina efeitos", () => {
    const effects = buildGuidedEffects(
      input({
        efeitosSelecionados: ["prorrogacao", "supressao", "reajuste"],
        valores: { supressao: "5.000,00", reajuste: "2,5" },
        modos: { reajuste: "percentual" },
      }),
      contrato.total_value,
    );
    expect(effects.map((efeito) => efeito.value_change)).toEqual([null, -5_000, 2_500]);
  });

  it("campo vazio vira efeito parcial, sem inventar valor", () => {
    expect(
      buildGuidedEffects(input({ efeitosSelecionados: ["acrescimo"] }), contrato.total_value),
    ).toEqual([{ kind: "acrescimo", value_change: null, new_end_date: null }]);
  });
});

describe("guidedAmendmentPreview", () => {
  it("antes/depois de valor, vigência e saldo com empenhos", () => {
    const previa = guidedAmendmentPreview({
      contrato,
      effects: buildGuidedEffects(
        input({
          efeitosSelecionados: ["prorrogacao", "acrescimo"],
          valores: { acrescimo: "10.000,00" },
        }),
        contrato.total_value,
      ),
      commitments: [{ amount: 40_000, status: "active" }],
    });
    expect(previa.valorAntes).toBe(100_000);
    expect(previa.valorDepois).toBe(110_000);
    expect(previa.vigenciaDepois).toBe("2027-12-31");
    expect(previa.saldoAntes).toBe(60_000);
    expect(previa.saldoDepois).toBe(70_000);
  });

  it("sem empenhos, saldo é null — nunca saldo cheio inventado", () => {
    const previa = guidedAmendmentPreview({ contrato, effects: [], commitments: [] });
    expect(previa.saldoAntes).toBeNull();
    expect(previa.saldoDepois).toBeNull();
  });
});

describe("validateGuidedAmendment", () => {
  const base = {
    contrato,
    aditivosExistentes: [],
    aditivosDoContrato: [],
    hoje: "2026-12-29",
  };

  it("prorrogação completa passa na pré-checagem legal", () => {
    const resultado = validateGuidedAmendment({ ...base, input: input() });
    expect(resultado.podeSalvar).toBe(true);
    expect(resultado.preChecagemLegalOk).toBe(true);
    expect(resultado.pendenciasFormalizacao).toEqual([]);
  });

  it("acréscimo dentro do limite passa; acima de 25% orienta sem bloquear rascunho", () => {
    const dentro = validateGuidedAmendment({
      ...base,
      input: input({ efeitosSelecionados: ["acrescimo"], valores: { acrescimo: "20.000,00" } }),
    });
    expect(dentro.preChecagemLegalOk).toBe(true);

    const acima = validateGuidedAmendment({
      ...base,
      input: input({ efeitosSelecionados: ["acrescimo"], valores: { acrescimo: "30.000,00" } }),
    });
    expect(acima.podeSalvar).toBe(true);
    expect(acima.preChecagemLegalOk).toBe(false);
    expect(acima.pendenciasFormalizacao.join(" ")).toContain("25%");
  });

  it("efeito parcial salva em elaboração e lista o que falta formalizar", () => {
    const resultado = validateGuidedAmendment({
      ...base,
      input: input({ novaData: "", justificativa: "", dataAssinatura: "" }),
    });
    expect(resultado.podeSalvar).toBe(true);
    expect(resultado.pendenciasFormalizacao.length).toBeGreaterThanOrEqual(3);
  });

  it("sem efeito escolhido, erro orienta voltar ao passo 2", () => {
    const resultado = validateGuidedAmendment({
      ...base,
      input: input({ efeitosSelecionados: [] }),
    });
    expect(resultado.podeSalvar).toBe(false);
    expect(resultado.erro).toContain("passo 2");
  });

  it("acréscimo em ata é vedado e contrato arquivado não recebe aditivo", () => {
    const ata = validateGuidedAmendment({
      ...base,
      contrato: { ...contrato, instrument_type: "ata_registro_precos" },
      input: input({ efeitosSelecionados: ["acrescimo"], valores: { acrescimo: "1.000,00" } }),
    });
    expect(ata.podeSalvar).toBe(false);
    expect(ata.erro).toContain("Ata de Registro de Preços");

    const arquivado = validateGuidedAmendment({
      ...base,
      contrato: { ...contrato, status: "arquivado" },
      input: input(),
    });
    expect(arquivado.podeSalvar).toBe(false);
  });

  it("número duplicado bloqueia, mas retomar o próprio rascunho não colide", () => {
    const existentes = [{ id: "a1", number: "1º Termo Aditivo", status: "rascunho" }];
    const duplicado = validateGuidedAmendment({
      ...base,
      aditivosDoContrato: existentes,
      input: input(),
    });
    expect(duplicado.podeSalvar).toBe(false);
    expect(duplicado.erro).toContain("Já existe termo");

    const retomado = validateGuidedAmendment({
      ...base,
      aditivosDoContrato: existentes,
      editandoId: "a1",
      input: input(),
    });
    expect(retomado.podeSalvar).toBe(true);
  });
});

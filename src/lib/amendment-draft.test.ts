import { describe, expect, it } from "vitest";
import {
  amendmentSummary,
  applyAmendmentEffects,
  formalizedAmendments,
  isFormalizedAmendment,
  normalizeAmendmentStatus,
  parseAmendmentEffects,
  validateAmendmentDraft,
  validateCompositeAmendment,
} from "./amendment-draft";
import { calcularLimitesArt125 } from "./contract-amendments";
import { calculateContractFinancialBalance } from "./contract-financial-balance";

const contrato = {
  status: "vigente",
  instrument_type: "contrato",
  start_date: "2026-01-01",
  end_date: "2026-12-31",
  total_value: 1000,
};

describe("estados do aditivo (Fase 7)", () => {
  it("legado sem status entra formalizado", () => {
    expect(normalizeAmendmentStatus(undefined)).toBe("formalizado");
    expect(normalizeAmendmentStatus(null)).toBe("formalizado");
    expect(isFormalizedAmendment({})).toBe(true);
    expect(isFormalizedAmendment({ status: "rascunho" })).toBe(false);
    expect(isFormalizedAmendment({ status: "cancelado" })).toBe(false);
  });

  it("rascunho e cancelado ficam fora do saldo financeiro e dos limites", () => {
    const aditivos = [
      { kind: "acrescimo", value_change: 100, status: "formalizado" },
      {
        kind: "acrescimo",
        value_change: 500,
        status: "rascunho",
        effects: [{ kind: "acrescimo", value_change: 500 }],
      },
      { kind: "supressao", value_change: -200, status: "cancelado" },
      { kind: "reajuste", value_change: 50 },
    ];
    const saldo = calculateContractFinancialBalance({
      currentContractValue: 1150,
      amendments: aditivos,
      commitments: [{ amount: 150, status: "active" }],
    });
    expect(saldo.amendmentsNet).toBe(150);
    expect(saldo.originalValue).toBe(1000);
    expect(saldo.availableValue).toBe(1000);

    const limites = calcularLimitesArt125({ valorVigenteAtual: 1150, aditivos });
    expect(limites.totalAcrescimos).toBe(100);
    expect(limites.totalSupressoesAbs).toBe(0);
    expect(limites.valorInicialAtualizado).toBe(1050);
    expect(formalizedAmendments(aditivos)).toHaveLength(2);
  });

  it("composto formalizado conta cada efeito separado nos limites, sem compensar", () => {
    const limites = calcularLimitesArt125({
      valorVigenteAtual: 1100,
      aditivos: [
        {
          kind: "composto",
          value_change: 100,
          status: "formalizado",
          effects: [
            { kind: "acrescimo", value_change: 200 },
            { kind: "supressao", value_change: -100 },
          ],
        },
      ],
    });
    expect(limites.valorOriginalContrato).toBe(1000);
    expect(limites.totalAcrescimos).toBe(200);
    expect(limites.totalSupressoesAbs).toBe(100);
    expect(limites.saldoAcrescimoDisponivel).toBe(50);
  });
});

describe("efeitos e resumo", () => {
  it("parseia effects do jsonb e descarta formato inválido", () => {
    expect(
      parseAmendmentEffects([
        { kind: "prorrogacao", new_end_date: "2027-12-31" },
        { kind: "acrescimo", value_change: "250.5" },
        { kind: "desconhecido", value_change: 1 },
        "lixo",
      ]),
    ).toEqual([
      { kind: "prorrogacao", value_change: null, new_end_date: "2027-12-31" },
      { kind: "acrescimo", value_change: 250.5, new_end_date: null },
    ]);
    expect(parseAmendmentEffects(null)).toEqual([]);
  });

  it("resumo do rascunho vem dos efeitos pretendidos, com campos oficiais zerados", () => {
    const resumo = amendmentSummary({
      kind: "composto",
      value_change: 0,
      new_end_date: null,
      status: "rascunho",
      effects: [
        { kind: "prorrogacao", new_end_date: "2027-06-30" },
        { kind: "acrescimo", value_change: 200 },
        { kind: "supressao", value_change: -50 },
      ],
    });
    expect(resumo.kind).toBe("composto");
    expect(resumo.valueChange).toBe(150);
    expect(resumo.newEndDate).toBe("2027-06-30");
    expect(resumo.status).toBe("rascunho");
  });

  it("rascunho pode ter efeito parcial; formalização exige efeito completo", () => {
    const parcial = [{ kind: "acrescimo" as const, value_change: null, new_end_date: null }];
    expect(validateAmendmentDraft({ numero: "1º TA", effects: parcial })).toBeNull();
    const formalizacao = validateCompositeAmendment({
      contrato,
      aditivosExistentes: [],
      numero: "1º TA",
      effects: parcial,
      dataAssinatura: "2026-12-01",
      observacoes: "Justificativa completa do termo.",
      hoje: "2026-12-29",
    });
    expect(formalizacao.valido).toBe(false);
    expect(formalizacao.erro).toContain("Informe o valor");
  });
});

describe("formalização composta", () => {
  it("aplica prorrogação + reajuste + acréscimo + supressão de uma vez", () => {
    const effects = [
      { kind: "prorrogacao" as const, value_change: null, new_end_date: "2027-12-31" },
      { kind: "reajuste" as const, value_change: 100, new_end_date: null },
      { kind: "acrescimo" as const, value_change: 200, new_end_date: null },
      { kind: "supressao" as const, value_change: -50, new_end_date: null },
    ];
    const resultado = validateCompositeAmendment({
      contrato,
      aditivosExistentes: [],
      numero: "1º TA",
      effects,
      dataAssinatura: "2026-12-01",
      observacoes: "Justificativa completa do termo composto.",
      hoje: "2026-12-29",
    });
    expect(resultado.valido).toBe(true);
    expect(resultado.valorChange).toBe(250);
    expect(resultado.novoValorContrato).toBe(1250);
    expect(resultado.novaDataFinal).toBe("2027-12-31");
    expect(applyAmendmentEffects(contrato, effects)).toEqual({
      total_value: 1250,
      end_date: "2027-12-31",
    });
  });

  it("respeita o teto do art. 125 somando o histórico formalizado, sem compensar supressão", () => {
    const resultado = validateCompositeAmendment({
      contrato: { ...contrato, total_value: 1200 },
      aditivosExistentes: [
        { number: "1º TA", kind: "acrescimo", value_change: 200, status: "formalizado" },
        // Rascunho alheio não consome limite.
        {
          number: "2º TA",
          kind: "acrescimo",
          value_change: 0,
          status: "rascunho",
          effects: [{ kind: "acrescimo", value_change: 900 }],
        },
      ],
      numero: "3º TA",
      effects: [
        { kind: "acrescimo", value_change: 100, new_end_date: null },
        { kind: "supressao", value_change: -100, new_end_date: null },
      ],
      dataAssinatura: "2026-12-01",
      observacoes: "Justificativa completa do termo composto.",
      hoje: "2026-12-29",
    });
    // Base 1000, teto 250, já usados 200: acréscimo de 100 excede mesmo com supressão igual.
    expect(resultado.valido).toBe(false);
    expect(resultado.erro).toContain("art. 125");
  });

  it("veda acréscimo em Ata e prorrogação retroativa também no composto", () => {
    const ata = validateCompositeAmendment({
      contrato: { ...contrato, instrument_type: "ata_registro_precos" },
      aditivosExistentes: [],
      numero: "1º TA",
      effects: [{ kind: "acrescimo", value_change: 10, new_end_date: null }],
      dataAssinatura: "2026-12-01",
      observacoes: "Justificativa completa do termo.",
      hoje: "2026-12-29",
    });
    expect(ata.valido).toBe(false);
    const retroativa = validateCompositeAmendment({
      contrato,
      aditivosExistentes: [],
      numero: "1º TA",
      effects: [{ kind: "prorrogacao", value_change: null, new_end_date: "2027-12-31" }],
      dataAssinatura: "2027-01-10",
      observacoes: "Justificativa completa do termo.",
      hoje: "2027-01-15",
    });
    expect(retroativa.valido).toBe(false);
  });

  it("número de rascunho reserva; cancelado libera", () => {
    const base = {
      contrato,
      numero: "1º TA",
      effects: [{ kind: "acrescimo" as const, value_change: 10, new_end_date: null }],
      dataAssinatura: "2026-12-01",
      observacoes: "Justificativa completa do termo.",
      hoje: "2026-12-29",
    };
    expect(
      validateCompositeAmendment({
        ...base,
        aditivosExistentes: [
          { number: "1º TA", kind: "outro", value_change: 0, status: "rascunho" },
        ],
      }).valido,
    ).toBe(false);
    expect(
      validateCompositeAmendment({
        ...base,
        aditivosExistentes: [
          { number: "1º TA", kind: "outro", value_change: 0, status: "cancelado" },
        ],
      }).valido,
    ).toBe(true);
  });
});

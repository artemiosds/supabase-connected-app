// Aditivo guiado (Fase 2 do Modo Básico): regras puras do assistente em
// 4 passos. Não cria regra paralela — monta os mesmos efeitos do aditivo
// em elaboração, valida com validateAmendmentDraft/validateCompositeAmendment
// e calcula antes/depois com applyAmendmentEffects + fórmula única de saldo.

import {
  applyAmendmentEffects,
  validateAmendmentDraft,
  validateCompositeAmendment,
  type AmendmentEffect,
  type AmendmentEffectKind,
} from "@/lib/amendment-draft";
import { numeroDecimal } from "@/lib/contratacao";
import { calculateContractFinancialBalance } from "@/lib/contract-financial-balance";
import type { AditivoHistoricoInput } from "@/lib/contract-amendments";

export type GuidedValueMode = "valor" | "percentual";

export type GuidedAmendmentInput = {
  numero: string;
  efeitosSelecionados: readonly AmendmentEffectKind[];
  novaData: string;
  /** Texto digitado por efeito financeiro (R$ ou %, conforme o modo). */
  valores: Partial<Record<"reajuste" | "acrescimo" | "supressao", string>>;
  modos: Partial<Record<"reajuste" | "acrescimo" | "supressao", GuidedValueMode>>;
  justificativa: string;
  dataAssinatura: string;
  isReforma: boolean;
  supressaoConsensual: boolean;
};

export type GuidedContract = {
  status: string;
  instrument_type: string;
  start_date: string;
  end_date: string;
  total_value: number;
};

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Converte o que a pessoa digitou nos efeitos gravados no rascunho.
 * Percentual incide sobre o valor vigente atual; supressão entra negativa.
 * Campo vazio/inválido vira efeito parcial (null), como no rascunho atual.
 */
export function buildGuidedEffects(
  input: GuidedAmendmentInput,
  valorVigente: number,
): AmendmentEffect[] {
  return input.efeitosSelecionados.map((kind) => {
    if (kind === "prorrogacao") {
      return { kind, value_change: null, new_end_date: input.novaData || null };
    }
    const texto = (input.valores[kind] ?? "").trim();
    const digitado = texto ? numeroDecimal(texto) : Number.NaN;
    if (!Number.isFinite(digitado) || digitado <= 0) {
      return { kind, value_change: null, new_end_date: null };
    }
    const magnitude =
      input.modos[kind] === "percentual"
        ? roundMoney((Number(valorVigente) || 0) * (digitado / 100))
        : roundMoney(digitado);
    return {
      kind,
      value_change: kind === "supressao" ? -magnitude : magnitude,
      new_end_date: null,
    };
  });
}

export type GuidedPreview = {
  valorAntes: number;
  valorDepois: number;
  vigenciaAntes: string;
  vigenciaDepois: string;
  /** null = sem base de empenhos; nunca saldo cheio inventado. */
  saldoAntes: number | null;
  saldoDepois: number | null;
  variacao: number;
};

/** Antes/depois da conferência (passo 4), sem aplicar nada ao contrato. */
export function guidedAmendmentPreview(params: {
  contrato: GuidedContract;
  effects: readonly AmendmentEffect[];
  commitments?: readonly { amount: number; status: string }[];
}): GuidedPreview {
  const depois = applyAmendmentEffects(params.contrato, params.effects);
  const saldo = (valor: number) =>
    calculateContractFinancialBalance({
      currentContractValue: valor,
      commitments: [...(params.commitments ?? [])],
    }).availableValue;
  return {
    valorAntes: Number(params.contrato.total_value) || 0,
    valorDepois: depois.total_value,
    vigenciaAntes: params.contrato.end_date,
    vigenciaDepois: depois.end_date,
    saldoAntes: saldo(Number(params.contrato.total_value) || 0),
    saldoDepois: saldo(depois.total_value),
    variacao: roundMoney(depois.total_value - (Number(params.contrato.total_value) || 0)),
  };
}

export type GuidedValidation = {
  /** Pode salvar em elaboração (efeito parcial é permitido). */
  podeSalvar: boolean;
  /** Erro que orienta a correção; o digitado é preservado pela tela. */
  erro: string | null;
  /** Pendências para formalizar depois (não bloqueiam o rascunho). */
  pendenciasFormalizacao: string[];
  /** Pré-checagem legal completa passou (limites, vigência, justificativa). */
  preChecagemLegalOk: boolean;
};

/**
 * Validação do guiado: salvar em elaboração exige só o rascunho íntegro;
 * a pré-checagem legal completa (mesma da formalização) roda quando os
 * dados estão completos e vira orientação, sem bloquear o rascunho.
 */
export function validateGuidedAmendment(params: {
  contrato: GuidedContract;
  aditivosExistentes: readonly AditivoHistoricoInput[];
  input: GuidedAmendmentInput;
  /** Id do rascunho retomado, para não colidir consigo mesmo. */
  editandoId?: string | null;
  aditivosDoContrato?: readonly { id: string; number: string; status?: string | null }[];
  hoje: string;
}): GuidedValidation {
  const { input } = params;
  const effects = buildGuidedEffects(input, params.contrato.total_value);

  if (params.contrato.status === "arquivado" || params.contrato.status === "rescindido") {
    return {
      podeSalvar: false,
      erro: "Este instrumento está rescindido ou arquivado e não pode receber aditivo. Volte e escolha outro contrato.",
      pendenciasFormalizacao: [],
      preChecagemLegalOk: false,
    };
  }
  if (input.efeitosSelecionados.length === 0) {
    return {
      podeSalvar: false,
      erro: "Escolha ao menos uma mudança no passo 2 (prorrogação, acréscimo, supressão ou reajuste).",
      pendenciasFormalizacao: [],
      preChecagemLegalOk: false,
    };
  }
  if (
    params.contrato.instrument_type === "ata_registro_precos" &&
    input.efeitosSelecionados.includes("acrescimo")
  ) {
    return {
      podeSalvar: false,
      erro: "Ata de Registro de Preços não admite acréscimo de valor. Desmarque o acréscimo no passo 2.",
      pendenciasFormalizacao: [],
      preChecagemLegalOk: false,
    };
  }

  const erroRascunho = validateAmendmentDraft({
    numero: input.numero,
    effects,
    signedAt: input.dataAssinatura || null,
  });
  if (erroRascunho) {
    return {
      podeSalvar: false,
      erro: erroRascunho,
      pendenciasFormalizacao: [],
      preChecagemLegalOk: false,
    };
  }

  const duplicado = (params.aditivosDoContrato ?? []).some(
    (item) =>
      item.id !== params.editandoId &&
      item.status !== "cancelado" &&
      item.number.trim().toLocaleLowerCase("pt-BR") ===
        input.numero.trim().toLocaleLowerCase("pt-BR"),
  );
  if (duplicado) {
    return {
      podeSalvar: false,
      erro: `Já existe termo com o número “${input.numero.trim()}” neste contrato. Ajuste o número no passo 3.`,
      pendenciasFormalizacao: [],
      preChecagemLegalOk: false,
    };
  }

  const pendencias: string[] = [];
  for (const effect of effects) {
    if (effect.kind === "prorrogacao" && !effect.new_end_date) {
      pendencias.push("Informar a nova data final da prorrogação.");
    }
    if (effect.kind !== "prorrogacao" && !effect.value_change) {
      pendencias.push(`Informar o valor/percentual do efeito selecionado.`);
    }
  }
  if (input.justificativa.trim().length < 10) {
    pendencias.push("Completar a justificativa (mínimo de 10 caracteres) para formalizar.");
  }
  if (!input.dataAssinatura) {
    pendencias.push("Informar a data de assinatura para formalizar.");
  } else if (input.dataAssinatura > params.hoje) {
    pendencias.push("A data de assinatura está no futuro; formalizar só na data ou depois.");
  }

  let preChecagemLegalOk = false;
  if (pendencias.length === 0) {
    const validacao = validateCompositeAmendment({
      contrato: params.contrato,
      aditivosExistentes: params.aditivosExistentes,
      numero: input.numero,
      effects,
      dataAssinatura: input.dataAssinatura,
      observacoes: input.justificativa,
      isReformaEdificioOuEquipamento: input.isReforma,
      supressaoConsensualConfirmada: input.supressaoConsensual,
      hoje: params.hoje,
    });
    preChecagemLegalOk = validacao.valido;
    if (!validacao.valido && validacao.erro) pendencias.push(validacao.erro);
  }

  return { podeSalvar: true, erro: null, pendenciasFormalizacao: pendencias, preChecagemLegalOk };
}

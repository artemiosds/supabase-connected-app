// Aditivo em elaboração (Fase 7 das prioridades).
//
// Estados: rascunho (editável, "em elaboração"), formalizado (imutável,
// efeitos aplicados ao contrato) e cancelado (descartado com soft delete e
// registro). Legado sem status é formalizado — foi assim que entrou.
//
// O rascunho guarda os efeitos pretendidos em `effects` e mantém os campos
// oficiais (value_change/new_end_date) zerados: nada dele entra em saldo,
// limites do art. 125, relatórios oficiais, qualidade ou linha do tempo
// oficial antes da formalização. Um mesmo documento pode compor vários
// efeitos (prorrogação, reajuste, acréscimo, supressão), aplicados de uma
// vez na formalização, respeitando os limites já existentes — a validação
// composta reutiliza validarNovoAditivo efeito a efeito, simulando o
// contrato e o histórico entre um efeito e outro (sem compensação entre
// acréscimo e supressão).

import {
  ROTULOS_TIPO_ADITIVO,
  validarNovoAditivo,
  type AditivoHistoricoInput,
  type ResumoLimitesArt125,
} from "@/lib/contract-amendments";

export const AMENDMENT_STATUSES = ["rascunho", "formalizado", "cancelado"] as const;
export type AmendmentStatus = (typeof AMENDMENT_STATUSES)[number];

export const ROTULOS_STATUS_ADITIVO: Record<AmendmentStatus, string> = {
  rascunho: "Em elaboração",
  formalizado: "Formalizado",
  cancelado: "Cancelado",
};

export const AMENDMENT_EFFECT_KINDS = [
  "prorrogacao",
  "reajuste",
  "acrescimo",
  "supressao",
] as const;
export type AmendmentEffectKind = (typeof AMENDMENT_EFFECT_KINDS)[number];

export type AmendmentEffect = {
  kind: AmendmentEffectKind;
  /** Variação financeira com sinal (supressão negativa); null = parcial. */
  value_change: number | null;
  /** Nova vigência da prorrogação; null = parcial. */
  new_end_date: string | null;
};

export type AmendmentLike = {
  kind: string;
  value_change: number;
  new_end_date?: string | null;
  signed_at?: string | null;
  status?: string | null;
  effects?: unknown;
};

/** Ausência de status é o legado: aditivo existente já formalizado. */
export function normalizeAmendmentStatus(status: string | null | undefined): AmendmentStatus {
  return status === "rascunho" || status === "cancelado" ? status : "formalizado";
}

export function isFormalizedAmendment(amendment: { status?: string | null }): boolean {
  return normalizeAmendmentStatus(amendment.status) === "formalizado";
}

export function isDraftAmendment(amendment: { status?: string | null }): boolean {
  return normalizeAmendmentStatus(amendment.status) === "rascunho";
}

export function isCancelledAmendment(amendment: { status?: string | null }): boolean {
  return normalizeAmendmentStatus(amendment.status) === "cancelado";
}

/** Só formalizados alimentam saldo, relatórios oficiais e qualidade. */
export function formalizedAmendments<T extends { status?: string | null }>(
  amendments: readonly T[],
): T[] {
  return amendments.filter(isFormalizedAmendment);
}

function isEffectKind(kind: unknown): kind is AmendmentEffectKind {
  return typeof kind === "string" && (AMENDMENT_EFFECT_KINDS as readonly string[]).includes(kind);
}

/** Lê effects do banco (jsonb) sem confiar no formato gravado. */
export function parseAmendmentEffects(value: unknown): AmendmentEffect[] {
  if (!Array.isArray(value)) return [];
  const effects: AmendmentEffect[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (!isEffectKind(record["kind"])) continue;
    const rawValue = record["value_change"];
    const parsedValue =
      rawValue === null || rawValue === undefined || rawValue === "" ? null : Number(rawValue);
    effects.push({
      kind: record["kind"],
      value_change: parsedValue !== null && Number.isFinite(parsedValue) ? parsedValue : null,
      new_end_date:
        typeof record["new_end_date"] === "string" && record["new_end_date"]
          ? record["new_end_date"].slice(0, 10)
          : null,
    });
  }
  return effects;
}

/**
 * Efeitos de um aditivo qualquer: os gravados, ou o efeito único legado
 * derivado de kind/value_change/new_end_date (apostilamento/outro sem
 * efeito financeiro não viram efeito composto).
 */
export function amendmentEffects(amendment: AmendmentLike): AmendmentEffect[] {
  const stored = parseAmendmentEffects(amendment.effects);
  if (stored.length > 0) return stored;
  if (isEffectKind(amendment.kind)) {
    return [
      {
        kind: amendment.kind,
        value_change: amendment.kind === "prorrogacao" ? 0 : Number(amendment.value_change) || 0,
        new_end_date: amendment.new_end_date ?? null,
      },
    ];
  }
  return [];
}

export type AmendmentSummary = {
  kind: string;
  kindLabel: string;
  /** Variação pretendida/aplicada: soma dos efeitos com sinal. */
  valueChange: number;
  newEndDate: string | null;
  effects: AmendmentEffect[];
  status: AmendmentStatus;
};

/**
 * Resumo efetivo para exibição e minuta: no rascunho vem dos efeitos
 * pretendidos; no formalizado, dos efeitos aplicados (ou do legado).
 */
export function amendmentSummary(amendment: AmendmentLike): AmendmentSummary {
  const effects = amendmentEffects(amendment);
  const status = normalizeAmendmentStatus(amendment.status);
  const kind =
    effects.length > 1 ? "composto" : effects.length === 1 ? effects[0]!.kind : amendment.kind;
  const valueChange =
    effects.length > 0
      ? Math.round(effects.reduce((sum, effect) => sum + (effect.value_change ?? 0), 0) * 100) / 100
      : Number(amendment.value_change) || 0;
  const newEndDate =
    effects.find((effect) => effect.kind === "prorrogacao")?.new_end_date ??
    amendment.new_end_date ??
    null;
  return {
    kind,
    kindLabel: ROTULOS_TIPO_ADITIVO[kind] ?? kind,
    valueChange,
    newEndDate,
    effects,
    status,
  };
}

/** kind gravado na linha: único, composto ou o tipo sem efeito (outro). */
export function amendmentKindForEffects(effects: readonly AmendmentEffect[], fallback = "outro") {
  if (effects.length > 1) return "composto";
  if (effects.length === 1) return effects[0]!.kind;
  return fallback;
}

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function formatarDataCurta(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : iso;
}

/** Descrição curta dos efeitos, marcando o que ainda está parcial. */
export function describeAmendmentEffects(effects: readonly AmendmentEffect[]): string[] {
  return effects.map((effect) => {
    const rotulo = ROTULOS_TIPO_ADITIVO[effect.kind] ?? effect.kind;
    if (effect.kind === "prorrogacao") {
      return effect.new_end_date
        ? `${rotulo} até ${formatarDataCurta(effect.new_end_date)}`
        : `${rotulo} (nova data pendente)`;
    }
    return effect.value_change
      ? `${rotulo} de ${moeda.format(Math.abs(effect.value_change))}`
      : `${rotulo} (valor pendente)`;
  });
}

function dataIsoValida(valor: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!match) return false;
  const data = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return (
    data.getUTCFullYear() === Number(match[1]) &&
    data.getUTCMonth() + 1 === Number(match[2]) &&
    data.getUTCDate() === Number(match[3])
  );
}

/**
 * Validação do rascunho: efeito parcial é permitido (valor/data ainda
 * vazios, justificativa curta, assinatura futura planejada); só o que já
 * foi preenchido precisa estar íntegro.
 */
export function validateAmendmentDraft(input: {
  numero: string;
  effects: readonly AmendmentEffect[];
  signedAt?: string | null;
}): string | null {
  const numero = input.numero.trim();
  if (!numero || numero.length > 60) {
    return "Informe o número provisório do termo (entre 1 e 60 caracteres).";
  }
  const kinds = new Set<string>();
  for (const effect of input.effects) {
    if (kinds.has(effect.kind)) {
      return "Cada efeito pode aparecer uma única vez no mesmo aditivo.";
    }
    kinds.add(effect.kind);
    if (effect.value_change !== null && !Number.isFinite(effect.value_change)) {
      return "Há efeito com valor inválido.";
    }
    if (
      (effect.kind === "acrescimo" || effect.kind === "reajuste") &&
      effect.value_change !== null &&
      effect.value_change < 0
    ) {
      return "Acréscimo e reajuste são registrados com valor positivo.";
    }
    if (effect.kind === "supressao" && effect.value_change !== null && effect.value_change > 0) {
      return "Supressão é registrada com variação negativa.";
    }
    if (effect.new_end_date && !dataIsoValida(effect.new_end_date)) {
      return "A nova data final da prorrogação é inválida.";
    }
  }
  if (input.signedAt && !dataIsoValida(input.signedAt)) {
    return "A data de assinatura planejada é inválida.";
  }
  return null;
}

export type CompositeValidationResult = {
  valido: boolean;
  erro?: string;
  valorChange: number;
  novoValorContrato: number;
  novaDataFinal: string;
  limites: ResumoLimitesArt125 | null;
};

const ORDEM_EFEITOS: AmendmentEffectKind[] = ["prorrogacao", "reajuste", "acrescimo", "supressao"];

/**
 * Validação estrita da formalização composta: cada efeito passa pelas
 * regras existentes (arts. 84, 107 e 125, vedação de acréscimo em ARP,
 * supressão consensual) sobre o contrato já simulado com os efeitos
 * anteriores do mesmo documento. O histórico considerado é só o
 * formalizado — rascunhos alheios não consomem limite nem saldo.
 */
export function validateCompositeAmendment(params: {
  contrato: {
    status: string;
    instrument_type: string;
    start_date: string;
    end_date: string;
    total_value: number;
  };
  aditivosExistentes: readonly AditivoHistoricoInput[];
  numero: string;
  effects: readonly AmendmentEffect[];
  dataAssinatura: string;
  observacoes: string;
  isReformaEdificioOuEquipamento?: boolean;
  supressaoConsensualConfirmada?: boolean;
  hoje?: string;
}): CompositeValidationResult {
  const falhar = (erro: string): CompositeValidationResult => ({
    valido: false,
    erro,
    valorChange: 0,
    novoValorContrato: Number(params.contrato.total_value) || 0,
    novaDataFinal: params.contrato.end_date,
    limites: null,
  });

  if (params.effects.length === 0) {
    return falhar("Selecione ao menos um efeito para formalizar o aditivo.");
  }
  const parcial = validateAmendmentDraft({
    numero: params.numero,
    effects: params.effects,
    signedAt: params.dataAssinatura,
  });
  if (parcial) return falhar(parcial);
  for (const effect of params.effects) {
    if (effect.kind === "prorrogacao" && !effect.new_end_date) {
      return falhar("Informe a nova data final da prorrogação para formalizar.");
    }
    if (effect.kind !== "prorrogacao" && !effect.value_change) {
      return falhar(
        `Informe o valor do efeito de ${ROTULOS_TIPO_ADITIVO[effect.kind] ?? effect.kind} para formalizar.`,
      );
    }
  }

  const simulado = { ...params.contrato };
  const historico: AditivoHistoricoInput[] = [...params.aditivosExistentes];
  let valorChangeTotal = 0;
  let limites: ResumoLimitesArt125 | null = null;
  const ordenados = [...params.effects].sort(
    (a, b) => ORDEM_EFEITOS.indexOf(a.kind) - ORDEM_EFEITOS.indexOf(b.kind),
  );
  for (const [indice, effect] of ordenados.entries()) {
    const validacao = validarNovoAditivo({
      contrato: simulado,
      aditivosExistentes: historico,
      novoAditivo: {
        // Só o primeiro efeito confere o número real contra o histórico;
        // os demais usam sufixo para não colidir com o efeito anterior.
        numero: indice === 0 ? params.numero : `${params.numero}·${effect.kind}`,
        tipo: effect.kind,
        ...(effect.new_end_date ? { novaData: effect.new_end_date } : {}),
        dataAssinatura: params.dataAssinatura,
        ...(effect.value_change ? { valorNumerico: Math.abs(effect.value_change) } : {}),
        observacoes: params.observacoes,
        isReformaEdificioOuEquipamento: Boolean(params.isReformaEdificioOuEquipamento),
        supressaoConsensualConfirmada: Boolean(params.supressaoConsensualConfirmada),
      },
      ...(params.hoje ? { hoje: params.hoje } : {}),
    });
    limites = validacao.limites;
    if (!validacao.valido) {
      return { ...falhar(validacao.erro ?? "Revise os efeitos do aditivo."), limites };
    }
    valorChangeTotal = Math.round((valorChangeTotal + validacao.valorChange) * 100) / 100;
    simulado.total_value = validacao.novoValorContrato;
    if (effect.kind === "prorrogacao" && effect.new_end_date) {
      simulado.end_date = effect.new_end_date;
    }
    historico.push({
      number: `${params.numero}·${effect.kind}`,
      kind: effect.kind,
      value_change: validacao.valorChange,
      new_end_date: effect.new_end_date,
      status: "formalizado",
    });
  }

  return {
    valido: true,
    valorChange: valorChangeTotal,
    novoValorContrato: simulado.total_value,
    novaDataFinal: simulado.end_date,
    limites,
  };
}

/**
 * Simulação pura do que a formalização aplica ao contrato (valor e
 * vigência). Rascunho não chama isto em nenhum cálculo oficial; serve à
 * prévia da tela e aos testes de formalização.
 */
export function applyAmendmentEffects(
  contrato: { total_value: number; end_date: string },
  effects: readonly AmendmentEffect[],
): { total_value: number; end_date: string } {
  let total = Number(contrato.total_value) || 0;
  let endDate = contrato.end_date;
  for (const effect of effects) {
    if (effect.kind === "prorrogacao" && effect.new_end_date) endDate = effect.new_end_date;
    else if (effect.value_change) total = Math.round((total + effect.value_change) * 100) / 100;
  }
  return { total_value: total, end_date: endDate };
}

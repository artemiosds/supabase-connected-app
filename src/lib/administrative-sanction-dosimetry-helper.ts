export type SanctionType =
  "advertencia" | "multa" | "impedimento_licitar" | "declaracao_inidoneidade";

export type InfractionSeverity = "leve" | "media" | "grave" | "gravissima";

export type SanctionMitigatingFactor =
  | "reparacao_integral_dano"
  | "programa_integridade_ativo"
  | "cooperacao_processual"
  | "primariedade";

export type SanctionAggravatingFactor =
  | "reincidencia_especifica"
  | "dolo_ou_ma_fe"
  | "dano_erario_relevante"
  | "impacto_saude_desabastecimento"
  | "resistencia_injustificada";

export interface DosimetryInput {
  sanctionType: SanctionType;
  contractValue: number;
  severity: InfractionSeverity;
  mitigatingFactors: SanctionMitigatingFactor[];
  aggravatingFactors: SanctionAggravatingFactor[];
  requestedFinePercentage?: number | undefined;
  requestedPeriodMonths?: number | undefined;
}

export interface DosimetryResult {
  sanctionType: SanctionType;
  legalBasis: string;
  suggestedFinePercentage: number;
  suggestedFineValue: number;
  suggestedPeriodMonths: number | null;
  severityMultiplier: number;
  netAdjustmentPercentage: number;
  technicalOpinionDraft: string;
  warnings: string[];
}

const MIN_FINE_PERCENT = 0.5;
const MAX_FINE_PERCENT = 30;
const MAX_IMPEDIMENTO_MONTHS = 36;
const MIN_INIDONEIDADE_MONTHS = 36;
const MAX_INIDONEIDADE_MONTHS = 72;

const SANCTION_LABELS: Record<SanctionType, string> = {
  advertencia: "Advertência por escrito",
  multa: "Multa administrativa",
  impedimento_licitar: "Impedimento de licitar e contratar",
  declaracao_inidoneidade: "Declaração de inidoneidade para licitar ou contratar",
};

const LEGAL_BASIS_MAP: Record<SanctionType, string> = {
  advertencia: "Art. 156, inciso I e § 2º, da Lei Federal nº 14.133/2021",
  multa: "Art. 156, inciso II e § 3º (c/c § 7º), da Lei Federal nº 14.133/2021",
  impedimento_licitar: "Art. 156, inciso III e § 4º (c/c § 7º), da Lei Federal nº 14.133/2021",
  declaracao_inidoneidade: "Art. 156, inciso IV e § 5º (c/c § 7º), da Lei Federal nº 14.133/2021",
};

const SEVERITY_CONFIG: Record<
  InfractionSeverity,
  {
    label: string;
    baseFinePercent: number;
    multiplier: number;
    baseImpedimentoMonths: number;
    baseInidoneidadeMonths: number;
  }
> = {
  leve: {
    label: "Leve",
    baseFinePercent: 2,
    multiplier: 1,
    baseImpedimentoMonths: 3,
    baseInidoneidadeMonths: 36,
  },
  media: {
    label: "Média",
    baseFinePercent: 8,
    multiplier: 1.25,
    baseImpedimentoMonths: 12,
    baseInidoneidadeMonths: 42,
  },
  grave: {
    label: "Grave",
    baseFinePercent: 15,
    multiplier: 1.5,
    baseImpedimentoMonths: 24,
    baseInidoneidadeMonths: 54,
  },
  gravissima: {
    label: "Gravíssima",
    baseFinePercent: 24,
    multiplier: 2,
    baseImpedimentoMonths: 36,
    baseInidoneidadeMonths: 66,
  },
};

const MITIGATING_FACTORS_META: Record<
  SanctionMitigatingFactor,
  { label: string; fineDelta: number; monthsDelta: number }
> = {
  reparacao_integral_dano: {
    label: "Reparação espontânea e integral do dano",
    fineDelta: -3.5,
    monthsDelta: -4,
  },
  programa_integridade_ativo: {
    label: "Programa de integridade implantado e eficaz",
    fineDelta: -2.5,
    monthsDelta: -3,
  },
  cooperacao_processual: {
    label: "Colaboração efetiva na instrução processual",
    fineDelta: -1.5,
    monthsDelta: -2,
  },
  primariedade: {
    label: "Primariedade do fornecedor contratado",
    fineDelta: -1.5,
    monthsDelta: -2,
  },
};

const AGGRAVATING_FACTORS_META: Record<
  SanctionAggravatingFactor,
  { label: string; fineDelta: number; monthsDelta: number }
> = {
  reincidencia_especifica: {
    label: "Reincidência específica em descumprimento contratual",
    fineDelta: 5,
    monthsDelta: 8,
  },
  dolo_ou_ma_fe: {
    label: "Dolo ou má-fé comprovada na execução",
    fineDelta: 4.5,
    monthsDelta: 6,
  },
  dano_erario_relevante: {
    label: "Prejuízo relevante comprovado ao erário",
    fineDelta: 4,
    monthsDelta: 6,
  },
  impacto_saude_desabastecimento: {
    label: "Impacto crítico na rede de saúde pública com risco de desabastecimento",
    fineDelta: 6,
    monthsDelta: 9,
  },
  resistencia_injustificada: {
    label: "Resistência injustificada ao cumprimento de notificações",
    fineDelta: 2.5,
    monthsDelta: 3,
  },
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Formata valor monetário em Real Brasileiro (BRL).
 */
export function formatarMoeda(valor: number): string {
  const safeValue = Number.isFinite(valor) ? valor : 0;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeValue);
}

/**
 * Valida se os parâmetros propostos (multa e prazo) respeitam os limites legais
 * definidos nos §§ 2º a 5º do Art. 156 da Lei nº 14.133/2021.
 */
export function validarLimitesLegaisSancao(
  type: SanctionType,
  finePercent?: number,
  months?: number,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (finePercent !== undefined) {
    if (!Number.isFinite(finePercent)) {
      errors.push("O percentual de multa informado é inválido.");
    } else if (type === "advertencia" && finePercent === 0) {
      // Advertência sem cumulação de multa é válida.
    } else {
      if (finePercent < MIN_FINE_PERCENT) {
        errors.push(
          "A multa administrativa não pode ser inferior a 0,5% do valor do contrato (Art. 156, § 3º).",
        );
      }
      if (finePercent > MAX_FINE_PERCENT) {
        errors.push(
          "A multa administrativa não pode ser superior a 30,0% do valor do contrato (Art. 156, § 3º).",
        );
      }
    }
  }

  if (months !== undefined) {
    if (!Number.isFinite(months) || months < 0) {
      errors.push("O prazo em meses informado é inválido.");
    } else if (type === "impedimento_licitar") {
      if (months < 1 || months > MAX_IMPEDIMENTO_MONTHS) {
        errors.push(
          "O impedimento de licitar e contratar deve ter prazo entre 1 e 36 meses (máximo de 3 anos — Art. 156, § 4º).",
        );
      }
    } else if (type === "declaracao_inidoneidade") {
      if (months < MIN_INIDONEIDADE_MONTHS || months > MAX_INIDONEIDADE_MONTHS) {
        errors.push(
          "A declaração de inidoneidade deve observar prazo mínimo de 36 meses (3 anos) e máximo de 72 meses (6 anos — Art. 156, § 5º).",
        );
      }
    } else if (months > 0) {
      errors.push("As sanções de advertência e multa isoladas não comportam prazo de impedimento.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Calcula a dosimetria jurídica e financeira da sanção administrativa conforme
 * os parâmetros do Art. 156 e § 1º da Lei nº 14.133/2021.
 */
export function calcularDosimetriaSancao(input: DosimetryInput): DosimetryResult {
  const warnings: string[] = [];
  const safeContractValue =
    Number.isFinite(input.contractValue) && input.contractValue > 0 ? input.contractValue : 0;

  if (safeContractValue === 0) {
    warnings.push(
      "Valor do contrato igual a zero ou inválido; o valor monetário da multa ficará zerado.",
    );
  }

  const severityMeta = SEVERITY_CONFIG[input.severity];
  const uniqueMitigating = Array.from(new Set(input.mitigatingFactors));
  const uniqueAggravating = Array.from(new Set(input.aggravatingFactors));

  if (input.sanctionType === "advertencia" && input.severity !== "leve") {
    warnings.push(
      "Art. 156, § 2º: advertência é aplicável exclusivamente a infrações leves quando não justificar penalidade mais grave.",
    );
  }

  if (uniqueAggravating.includes("impacto_saude_desabastecimento")) {
    warnings.push(
      "Infração de saúde com risco de desabastecimento considerada agravante relevante na dosimetria.",
    );
  }

  const mitigatingDeltaFine = uniqueMitigating.reduce(
    (acc, factor) => acc + MITIGATING_FACTORS_META[factor].fineDelta,
    0,
  );
  const aggravatingDeltaFine = uniqueAggravating.reduce(
    (acc, factor) => acc + AGGRAVATING_FACTORS_META[factor].fineDelta,
    0,
  );
  const mitigatingDeltaMonths = uniqueMitigating.reduce(
    (acc, factor) => acc + MITIGATING_FACTORS_META[factor].monthsDelta,
    0,
  );
  const aggravatingDeltaMonths = uniqueAggravating.reduce(
    (acc, factor) => acc + AGGRAVATING_FACTORS_META[factor].monthsDelta,
    0,
  );

  const netAdjustmentPercentage = round2(aggravatingDeltaFine + mitigatingDeltaFine);

  const rawFinePercent =
    input.requestedFinePercentage !== undefined && Number.isFinite(input.requestedFinePercentage)
      ? input.requestedFinePercentage
      : severityMeta.baseFinePercent + netAdjustmentPercentage;

  let suggestedFinePercentage: number;
  if (input.sanctionType === "advertencia" && input.requestedFinePercentage === undefined) {
    suggestedFinePercentage = MIN_FINE_PERCENT;
    warnings.push(
      "Percentual mínimo referencial de 0,5% calculado para eventual cumulação de multa nos termos do Art. 156, § 7º.",
    );
  } else {
    if (rawFinePercent < MIN_FINE_PERCENT) {
      suggestedFinePercentage = MIN_FINE_PERCENT;
      warnings.push(
        "Multa ajustada para o piso legal de 0,5% (Art. 156, § 3º da Lei 14.133/2021).",
      );
    } else if (rawFinePercent > MAX_FINE_PERCENT) {
      suggestedFinePercentage = MAX_FINE_PERCENT;
      warnings.push(
        "Multa ajustada para o teto legal de 30,0% (Art. 156, § 3º da Lei 14.133/2021).",
      );
    } else {
      suggestedFinePercentage = round2(rawFinePercent);
    }
  }

  const suggestedFineValue = round2((safeContractValue * suggestedFinePercentage) / 100);

  let suggestedPeriodMonths: number | null = null;
  if (input.sanctionType === "impedimento_licitar") {
    const rawMonths =
      input.requestedPeriodMonths !== undefined && Number.isFinite(input.requestedPeriodMonths)
        ? Math.round(input.requestedPeriodMonths)
        : Math.round(
            severityMeta.baseImpedimentoMonths + aggravatingDeltaMonths + mitigatingDeltaMonths,
          );
    if (rawMonths < 1) {
      suggestedPeriodMonths = 1;
      warnings.push("Prazo de impedimento ajustado para o mínimo operacional de 1 mês.");
    } else if (rawMonths > MAX_IMPEDIMENTO_MONTHS) {
      suggestedPeriodMonths = MAX_IMPEDIMENTO_MONTHS;
      warnings.push(
        "Prazo de impedimento ajustado para o teto legal de 36 meses (3 anos — Art. 156, § 4º).",
      );
    } else {
      suggestedPeriodMonths = rawMonths;
    }
  } else if (input.sanctionType === "declaracao_inidoneidade") {
    const rawMonths =
      input.requestedPeriodMonths !== undefined && Number.isFinite(input.requestedPeriodMonths)
        ? Math.round(input.requestedPeriodMonths)
        : Math.round(
            severityMeta.baseInidoneidadeMonths + aggravatingDeltaMonths + mitigatingDeltaMonths,
          );
    if (rawMonths < MIN_INIDONEIDADE_MONTHS) {
      suggestedPeriodMonths = MIN_INIDONEIDADE_MONTHS;
      warnings.push(
        "Prazo de inidoneidade ajustado para o piso legal de 36 meses (3 anos — Art. 156, § 5º).",
      );
    } else if (rawMonths > MAX_INIDONEIDADE_MONTHS) {
      suggestedPeriodMonths = MAX_INIDONEIDADE_MONTHS;
      warnings.push(
        "Prazo de inidoneidade ajustado para o teto legal de 72 meses (6 anos — Art. 156, § 5º).",
      );
    } else {
      suggestedPeriodMonths = rawMonths;
    }
  }

  const legalBasis = LEGAL_BASIS_MAP[input.sanctionType];

  const listaAgravantes =
    uniqueAggravating.length > 0
      ? uniqueAggravating.map((item) => `- ${AGGRAVATING_FACTORS_META[item].label}`).join("\n")
      : "- Nenhuma circunstância agravante registrada.";

  const listaAtenuantes =
    uniqueMitigating.length > 0
      ? uniqueMitigating.map((item) => `- ${MITIGATING_FACTORS_META[item].label}`).join("\n")
      : "- Nenhuma circunstância atenuante registrada.";

  const linhaPrazo =
    suggestedPeriodMonths !== null
      ? `- Prazo sugerido da restrição: ${suggestedPeriodMonths} mês(es) (${(suggestedPeriodMonths / 12).toFixed(1).replace(".", ",")} ano(s))`
      : "- Restrição temporal de licitar/contratar: Não aplicável à espécie selecionada";

  const technicalOpinionDraft = `# MINUTA DE PARECER TÉCNICO DE DOSIMETRIA SANCIONATÓRIA
ENQUADRAMENTO LEGAL: ${legalBasis} (c/c Art. 156, § 1º — Critérios de Dosimetria)

## 1. PARÂMETROS OBJETIVOS DO CONTRATO E DA INFRAÇÃO
- Sanção Proposta: ${SANCTION_LABELS[input.sanctionType]}
- Valor de Referência do Contrato: ${formatarMoeda(safeContractValue)}
- Natureza e Gravidade da Infração (Art. 156, § 1º, I): ${severityMeta.label} (fator ${severityMeta.multiplier.toFixed(2).replace(".", ",")}x)

## 2. CIRCUNSTÂNCIAS AGRAVANTES E ATENUANTES (ART. 156, § 1º, III e IV)
Circunstâncias Agravantes Apuradas:
${listaAgravantes}

Circunstâncias Atenuantes Apuradas:
${listaAtenuantes}

- Impacto líquido da dosimetria sobre a base sancionatória: ${netAdjustmentPercentage >= 0 ? "+" : ""}${netAdjustmentPercentage.toFixed(2).replace(".", ",")}%

## 3. RESULTADO DA DOSIMETRIA E PROPOSTA PARA DESPACHO
- Percentual de Multa Sugerido (Art. 156, § 3º — limites de 0,5% a 30,0%): ${suggestedFinePercentage.toFixed(2).replace(".", ",")}%
- Valor Estimado da Multa: ${formatarMoeda(suggestedFineValue)}
${linhaPrazo}

Conclusão: Submete-se a presente análise de dosimetria ao Secretário / Autoridade Competente para avaliação de contraditório, ampla defesa (Arts. 157 e 158 da Lei nº 14.133/2021) e eventual decisão sancionatória motivada.`;

  return {
    sanctionType: input.sanctionType,
    legalBasis,
    suggestedFinePercentage,
    suggestedFineValue,
    suggestedPeriodMonths,
    severityMultiplier: severityMeta.multiplier,
    netAdjustmentPercentage,
    technicalOpinionDraft,
    warnings,
  };
}

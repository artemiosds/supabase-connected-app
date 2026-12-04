export type TipoTermoRecebimento = "provisorio" | "definitivo";

export type CondicaoArmazenamento = "ambiente" | "refrigerado_2_a_8" | "congelado";

export type BlocoFinanciamentoFns = "APS" | "MAC" | "FarmaciaBasica" | "Vigilancia" | "Geral";

export interface ItemRecebimentoSaude {
  itemNumber: number;
  description: string;
  unit: string;
  quantityOrdered: number;
  quantityDelivered: number;
  lotNumber: string;
  expirationDate: string; // YYYY-MM-DD
  anvisaRegistration?: string | undefined;
  storageCondition: CondicaoArmazenamento;
  temperatureObserved?: number | undefined;
  conformsSpecification: boolean;
  observations?: string | undefined;
}

export interface MembroComissaoRecebimento {
  name: string;
  role: string;
  registration?: string | undefined;
}

export interface DadosTermoRecebimentoSaude {
  termoType: TipoTermoRecebimento;
  termNumber: string;
  issueDate: string; // YYYY-MM-DD
  contractNumber: string;
  processNumber?: string | undefined;
  supplyOrderNumber?: string | undefined;
  supplierName: string;
  supplierCnpj: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceTotalValue: number;
  healthUnitName: string;
  blockFns?: BlocoFinanciamentoFns | undefined;
  items: ItemRecebimentoSaude[];
  fiscalName: string;
  fiscalRegistration: string;
  committeeMembers?: MembroComissaoRecebimento[] | undefined;
  conclusionText: string;
  isApproved: boolean;
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const BLOCO_FNS_LABELS: Record<BlocoFinanciamentoFns, string> = {
  APS: "Atenção Primária à Saúde (APS) — FNS",
  MAC: "Média e Alta Complexidade (MAC) — FNS",
  FarmaciaBasica: "Assistência Farmacêutica / Farmácia Básica — FNS",
  Vigilancia: "Vigilância em Saúde — FNS",
  Geral: "Fundo Municipal de Saúde (FMS / Recursos Próprios e FNS Geral)",
};

const STORAGE_LABELS: Record<CondicaoArmazenamento, string> = {
  ambiente: "Temperatura ambiente (até 30°C)",
  refrigerado_2_a_8: "Refrigerado (+2°C a +8°C)",
  congelado: "Congelado (<= -15°C)",
};

function parseUtcDateParts(
  isoDate: string,
): { year: number; month: number; day: number; utcMs: number } | null {
  if (!ISO_DATE_PATTERN.test(isoDate)) {
    return null;
  }
  const [year, month, day] = isoDate.split("-").map(Number);
  if (year == null || month == null || day == null) {
    return null;
  }
  const utcMs = Date.UTC(year, month - 1, day);
  if (new Date(utcMs).toISOString().slice(0, 10) !== isoDate) {
    return null;
  }
  return { year, month, day, utcMs };
}

function formatCurrencyBrl(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateBr(isoDate: string): string {
  const parsed = parseUtcDateParts(isoDate);
  if (!parsed) return isoDate;
  const dd = String(parsed.day).padStart(2, "0");
  const mm = String(parsed.month).padStart(2, "0");
  return `${dd}/${mm}/${parsed.year}`;
}

/**
 * Valida a validade sanitária de medicamento/insumo na data da entrega.
 * Regras:
 * - Validade anterior ou igual à data da entrega => valido: false.
 * - Vida útil menor que mesesMinimosValidade => emite alerta sanitário.
 */
export function validarValidadeMedicamento(
  dataValidadeISO: string,
  dataEntregaISO: string,
  mesesMinimosValidade = 12,
): { valido: boolean; mesesRestantes: number; alerta: string | null } {
  const validade = parseUtcDateParts(dataValidadeISO);
  const entrega = parseUtcDateParts(dataEntregaISO);

  if (!validade || !entrega) {
    return {
      valido: false,
      mesesRestantes: 0,
      alerta: "Data de validade ou data de entrega em formato inválido.",
    };
  }

  const diffDays = Math.round((validade.utcMs - entrega.utcMs) / 86_400_000);
  if (diffDays <= 0) {
    return {
      valido: false,
      mesesRestantes: 0,
      alerta: "Produto vencido ou com data de validade igual/anterior à data de entrega.",
    };
  }

  const mesesBrutos =
    (validade.year - entrega.year) * 12 +
    (validade.month - entrega.month) +
    (validade.day - entrega.day) / 30;
  const mesesRestantes = Math.max(0, Number(mesesBrutos.toFixed(1)));

  if (mesesRestantes < mesesMinimosValidade) {
    return {
      valido: true,
      mesesRestantes,
      alerta: `Vida útil reduzida (${mesesRestantes} mês/meses restantes): inferior ao mínimo sanitário padrão de ${mesesMinimosValidade} meses.`,
    };
  }

  return {
    valido: true,
    mesesRestantes,
    alerta: null,
  };
}

/**
 * Valida a conformidade térmica da cadeia de frio ou armazenamento ambiente.
 */
export function validarCadeiaFrio(
  condicao: CondicaoArmazenamento,
  tempObservada?: number,
): { conforme: boolean; mensagem: string } {
  if (condicao === "refrigerado_2_a_8") {
    if (tempObservada === undefined || !Number.isFinite(tempObservada)) {
      return {
        conforme: false,
        mensagem: "Temperatura não registrada para item refrigerado (exigido entre +2°C e +8°C).",
      };
    }
    if (tempObservada >= 2 && tempObservada <= 8) {
      return {
        conforme: true,
        mensagem: `Cadeia de frio conforme (${tempObservada}°C dentro da faixa de +2°C a +8°C).`,
      };
    }
    return {
      conforme: false,
      mensagem: `Desvio térmico em item refrigerado (${tempObservada}°C): fora da faixa exigida de +2°C a +8°C.`,
    };
  }

  if (condicao === "congelado") {
    if (tempObservada === undefined || !Number.isFinite(tempObservada)) {
      return {
        conforme: false,
        mensagem: "Temperatura não registrada para item congelado (exigido <= -15°C).",
      };
    }
    if (tempObservada <= -15) {
      return {
        conforme: true,
        mensagem: `Congelamento conforme (${tempObservada}°C <= -15°C).`,
      };
    }
    return {
      conforme: false,
      mensagem: `Desvio térmico em item congelado (${tempObservada}°C): acima do limite máximo de -15°C.`,
    };
  }

  if (tempObservada === undefined) {
    return {
      conforme: true,
      mensagem: "Armazenamento em temperatura ambiente (até 30°C).",
    };
  }

  if (!Number.isFinite(tempObservada)) {
    return {
      conforme: false,
      mensagem: "Temperatura ambiente informada em formato inválido.",
    };
  }

  if (tempObservada <= 30) {
    return {
      conforme: true,
      mensagem: `Temperatura ambiente conforme (${tempObservada}°C <= 30°C).`,
    };
  }

  return {
    conforme: false,
    mensagem: `Desvio térmico em item ambiente (${tempObservada}°C): acima do limite de 30°C.`,
  };
}

/**
 * Avalia a conformidade quantitativa, técnica e térmica de todos os itens recebidos.
 */
export function avaliarConformidadeGeral(itens: ItemRecebimentoSaude[]): {
  totalItens: number;
  itensConformes: number;
  todosConformes: boolean;
  pendencias: string[];
} {
  const pendencias: string[] = [];
  let itensConformes = 0;

  for (const item of itens) {
    let itemOk = true;
    const prefix = `Item ${item.itemNumber} (${item.description})`;

    if (item.quantityDelivered < item.quantityOrdered) {
      itemOk = false;
      pendencias.push(
        `${prefix}: entrega parcial (${item.quantityDelivered} de ${item.quantityOrdered} ${item.unit}).`,
      );
    }

    const frio = validarCadeiaFrio(item.storageCondition, item.temperatureObserved);
    if (!frio.conforme) {
      itemOk = false;
      pendencias.push(`${prefix}: ${frio.mensagem}`);
    }

    if (!item.conformsSpecification) {
      itemOk = false;
      const detalhe = item.observations?.trim() ? ` — ${item.observations.trim()}` : "";
      pendencias.push(`${prefix}: reprovado na conferência de especificação técnica${detalhe}.`);
    }

    if (itemOk) {
      itensConformes += 1;
    }
  }

  const totalItens = itens.length;

  return {
    totalItens,
    itensConformes,
    todosConformes: itensConformes === totalItens && pendencias.length === 0,
    pendencias,
  };
}

/**
 * Gera o texto estruturado oficial do Termo de Recebimento Provisório ou
 * Definitivo da Saúde fundamentado no Art. 140 da Lei nº 14.133/2021.
 */
export function gerarTextoEstruturadoTermo(dados: DadosTermoRecebimentoSaude): string {
  const isProvisorio = dados.termoType === "provisorio";
  const tituloTermo = isProvisorio
    ? "TERMO DE RECEBIMENTO PROVISÓRIO (TRP)"
    : "TERMO DE RECEBIMENTO DEFINITIVO (TRD)";
  const enquadramentoArt140 = isProvisorio
    ? 'Art. 140, inciso II, alínea "a", da Lei Federal nº 14.133/2021 (recebimento provisório para efeito de posterior verificação de conformidade).'
    : 'Art. 140, inciso II, alínea "b", e §§ 1º a 3º, da Lei Federal nº 14.133/2021 (recebimento definitivo após verificação da qualidade, quantidade e adequação sanitária).';

  const blocoFnsLabel = BLOCO_FNS_LABELS[dados.blockFns ?? "Geral"];
  const conformidade = avaliarConformidadeGeral(dados.items);

  const linhasItens = dados.items
    .map((item) => {
      const statusItem = item.conformsSpecification ? "CONFORME" : "NÃO CONFORME";
      const obs = item.observations?.trim() ? ` | Obs.: ${item.observations.trim()}` : "";
      return `- Item ${String(item.itemNumber).padStart(2, "0")}: ${item.description} (${item.unit}) — Solicitado: ${item.quantityOrdered} | Entregue: ${item.quantityDelivered} | Situação: ${statusItem}${obs}`;
    })
    .join("\n");

  const linhasSanitarias = dados.items
    .map((item) => {
      const frio = validarCadeiaFrio(item.storageCondition, item.temperatureObserved);
      const validade = validarValidadeMedicamento(item.expirationDate, dados.issueDate);
      const tempTexto =
        item.temperatureObserved !== undefined
          ? `${item.temperatureObserved}°C`
          : "Não aplicável/N.R.";
      const registroAnvisa = item.anvisaRegistration?.trim() || "Não informado";
      const statusValidade = validade.alerta
        ? `${formatDateBr(item.expirationDate)} [${validade.alerta}]`
        : `${formatDateBr(item.expirationDate)} (${validade.mesesRestantes} meses — Adequada)`;

      return `- Item ${String(item.itemNumber).padStart(2, "0")} (${item.description}): Lote ${item.lotNumber} | Validade: ${statusValidade} | Registro ANVISA/MS: ${registroAnvisa} | Armazenamento: ${STORAGE_LABELS[item.storageCondition]} | Temp. Observada: ${tempTexto} (${frio.conforme ? "Cadeia de Frio OK" : "DESVIO TÉRMICO"})`;
    })
    .join("\n");

  const blocoPendencias =
    conformidade.pendencias.length > 0
      ? `\nPendências identificadas na conferência (${conformidade.pendencias.length}):\n${conformidade.pendencias.map((p) => `- ${p}`).join("\n")}\n`
      : "\nNenhuma pendência quantitativa, técnica ou térmica identificada na conferência.\n";

  const membrosComissao =
    dados.committeeMembers && dados.committeeMembers.length > 0
      ? `\nComissão de Recebimento:\n${dados.committeeMembers
          .map(
            (m) =>
              `- ${m.name} — ${m.role}${m.registration ? ` (Matrícula: ${m.registration})` : ""}`,
          )
          .join("\n")}`
      : "";

  return `# ${tituloTermo}
TERMO Nº: ${dados.termNumber} | DATA DE EMISSÃO: ${formatDateBr(dados.issueDate)}
FUNDAMENTAÇÃO LEGAL: ${enquadramentoArt140}

---

## 1. IDENTIFICAÇÃO DO CONTRATO, NOTA FISCAL E FORNECEDOR
- Contrato Administrativo nº: ${dados.contractNumber}
${dados.processNumber ? `- Processo Administrativo nº: ${dados.processNumber}\n` : ""}${dados.supplyOrderNumber ? `- Ordem de Fornecimento (OF) nº: ${dados.supplyOrderNumber}\n` : ""}- Fornecedor Contratado: ${dados.supplierName} (CNPJ: ${dados.supplierCnpj})
- Nota Fiscal nº: ${dados.invoiceNumber} | Emissão da NF: ${formatDateBr(dados.invoiceDate)} | Valor Total: ${formatCurrencyBrl(dados.invoiceTotalValue)}

## 2. UNIDADE SOLICITANTE E BLOCO DE FINANCIAMENTO DO FNS
- Unidade de Saúde / Destino: ${dados.healthUnitName}
- Bloco de Financiamento SUS / FNS: ${blocoFnsLabel}

## 3. RELAÇÃO QUALITATIVA E QUANTITATIVA DOS BENS/MEDICAMENTOS
Total de itens conferidos: ${conformidade.totalItens} (${conformidade.itensConformes} em plena conformidade).

${linhasItens}

## 4. CONTROLE SANITÁRIO (LOTES, VALIDADES, REGISTROS ANVISA E CADEIA DE FRIO)
${linhasSanitarias}
${blocoPendencias}
## 5. PARECER CONCLUSIVO E ATESTO DO FISCAL / COMISSÃO (ART. 140 DA LEI Nº 14.133/2021)
- Situação Final do Recebimento: ${dados.isApproved ? "APROVADO / ATESTADO" : "REPROVADO / RECEBIMENTO COM RESSALVAS"}
- Fundamentação Legal: ${enquadramentoArt140}
- Conclusão Técnica: ${dados.conclusionText}

___________________________________
Fiscal Responsável: ${dados.fiscalName}
Matrícula Funcional: ${dados.fiscalRegistration}${membrosComissao}`;
}

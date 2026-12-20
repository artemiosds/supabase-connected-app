// =============================================================================
// executive-report-pdf-helper.ts — Motor do Relatório Executivo Oficial (PDF/TCE)
// Primus Gestão — Lei 14.133/2021
// =============================================================================

export interface ExecutiveReportKpis {
  totalContratado: number;
  totalConsumido: number;
  saldoRestante: number;
  percentualConsumo: number;
  totalContratos: number;
  contratosVigentes: number;
}

export interface ExecutiveReportGovernanca {
  aderenciaPcaPercent: number;
  totalDemandasPca: number;
  demandasConvertidas: number;
  limiteDispensaObras: number;
  consumoDispensaObras: number;
  limiteDispensaCompras: number;
  consumoDispensaCompras: number;
}

export interface ExecutiveReportFornecedor {
  name: string;
  total: number;
  percentual: number;
}

export interface ExecutiveReportItemContrato {
  numero: string;
  tipo: string;
  fornecedor: string;
  objeto: string;
  total: number;
  consumido: number;
  saldo: number;
  percentual: number;
  status: string;
  vigenciaFim?: string | null;
}

export interface ExecutiveReportPayload {
  tenantName: string;
  periodoRotulo: string; // Ex: "Exercício 2026", "Últimos 12 Meses"
  kpis: ExecutiveReportKpis;
  governanca: ExecutiveReportGovernanca;
  governanceNotes?: string[];
  strategicSummary?: string[];
  topFornecedores: ExecutiveReportFornecedor[];
  contratos: ExecutiveReportItemContrato[];
  generatedBy: string;
  generatedAt?: Date;
}

export interface DispensaMargemResumo {
  consumido: number;
  limite: number;
  percentual: number;
  margemRestante: number;
}

function safeFinite(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  return value;
}

function roundTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Formata valor monetário em Real brasileiro (`R$ 0,00`), normalizando espaços
 * inquebráveis emitidos pelo `Intl.NumberFormat` para espaço padrão.
 */
export function formatBrl(value: number | null | undefined): string {
  const num = safeFinite(value);
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(num)
    .replace(/[\u00a0\u202f]/g, " ");
}

/**
 * Formata percentual com 1 casa decimal (`0,0%`), normalizando espaços
 * inquebráveis e valores inválidos.
 */
export function formatPercent(value: number | null | undefined): string {
  const num = safeFinite(value);
  return `${num.toFixed(1).replace(".", ",")}%`;
}

/**
 * Calcula percentual de consumo e margem restante para os limites de dispensa
 * previstos no art. 75, I e II da Lei 14.133/2021.
 */
export function calcularMargemDispensa(
  consumidoRaw: number | null | undefined,
  limiteRaw: number | null | undefined,
): DispensaMargemResumo {
  const consumido = Math.max(0, roundTwo(safeFinite(consumidoRaw)));
  const limite = Math.max(0, roundTwo(safeFinite(limiteRaw)));
  const percentual =
    limite > 0 ? Math.round(((consumido / limite) * 100 + Number.EPSILON) * 10) / 10 : 0;
  const margemRestante = Math.max(0, roundTwo(limite - consumido));
  return {
    consumido,
    limite,
    percentual,
    margemRestante,
  };
}

function formatDateTimePtBr(date: Date | undefined): string {
  const target = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(target)
    .replace(/[\u00a0\u202f]/g, " ");
}

function safeText(value: string | null | undefined, fallback = "—"): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

/**
 * Consolida o texto estruturado formal do Relatório Executivo Oficial em 6 seções
 * prontas para renderização no motor gráfico PDF/TCE.
 */
export function buildExecutiveReportDocumentText(payload: ExecutiveReportPayload): string {
  const tenantName = safeText(payload.tenantName, "Secretaria Municipal de Saúde");
  const periodoRotulo = safeText(payload.periodoRotulo, "Exercício Atual");
  const generatedBy = safeText(payload.generatedBy, "Usuário do Sistema");
  const emittedAt = formatDateTimePtBr(payload.generatedAt);

  const kpis = payload.kpis;
  const gov = payload.governanca;
  const obras = calcularMargemDispensa(gov.consumoDispensaObras, gov.limiteDispensaObras);
  const compras = calcularMargemDispensa(gov.consumoDispensaCompras, gov.limiteDispensaCompras);

  const top5 = (payload.topFornecedores ?? []).slice(0, 5);
  const contratos = payload.contratos ?? [];

  const linhas: string[] = [
    "RELATÓRIO EXECUTIVO OFICIAL DE CONTRATAÇÕES E EXECUÇÃO FINANCEIRA",
    "",
    "1. IDENTIFICAÇÃO E PERÍODO",
    `Órgão / Secretaria: ${tenantName}`,
    `Período Avaliado: ${periodoRotulo}`,
    `Data/Hora da Emissão: ${emittedAt}`,
    `Emitido por: ${generatedBy}`,
    "",
    "2. PAINEL CONSOLIDADO DE EXECUÇÃO FINANCEIRA (KPIs)",
    `Total Contratado: ${formatBrl(kpis.totalContratado)}`,
    `Executado via Ordens de Fornecimento: ${formatBrl(kpis.totalConsumido)}`,
    `Saldo a Executar: ${formatBrl(kpis.saldoRestante)}`,
    `Taxa de execução das OFs: ${formatPercent(kpis.percentualConsumo)}`,
    `Instrumentos Monitorados: ${Math.max(0, Math.trunc(safeFinite(kpis.totalContratos)))} (${Math.max(0, Math.trunc(safeFinite(kpis.contratosVigentes)))} vigentes)`,
    "",
    payload.governanceNotes
      ? "3. GOVERNANÇA E PLANEJAMENTO (PCA)"
      : "3. CONFORMIDADE LEGAL & GOVERNANÇA (LEI 14.133/2021 & PCA)",
    ...(payload.governanceNotes ?? [
      `Aderência ao Plano de Contratações Anual (PCA): ${formatPercent(gov.aderenciaPcaPercent)} de demandas cumpridas (${Math.max(0, Math.trunc(safeFinite(gov.demandasConvertidas)))} de ${Math.max(0, Math.trunc(safeFinite(gov.totalDemandasPca)))}).`,
      "Limites de Dispensa de Licitação (art. 75, I e II):",
      `- Obras e Serviços de Engenharia (art. 75, I): Consumido ${formatBrl(obras.consumido)} de ${formatBrl(obras.limite)} (${formatPercent(obras.percentual)} consumido | Margem restante: ${formatBrl(obras.margemRestante)})`,
      `- Compras e Serviços Gerais (art. 75, II): Consumido ${formatBrl(compras.consumido)} de ${formatBrl(compras.limite)} (${formatPercent(compras.percentual)} consumido | Margem restante: ${formatBrl(compras.margemRestante)})`,
      "",
    ]),
    "4. TOP FORNECEDORES (CONCENTRAÇÃO DE MERCADO)",
  ];

  if (top5.length === 0) {
    linhas.push("Nenhum fornecedor com contratos vinculados foi registrado no período avaliado.");
  } else {
    top5.forEach((fornecedor, index) => {
      linhas.push(
        `${index + 1}. ${safeText(fornecedor.name, "Fornecedor não identificado")} — ${formatBrl(fornecedor.total)} (${formatPercent(fornecedor.percentual)})`,
      );
    });
  }

  linhas.push("", "5. DEMONSTRATIVO SINTÉTICO DOS INSTRUMENTOS CONTRATUAIS");

  if (contratos.length === 0) {
    linhas.push(
      "Nenhum contrato ou ata de registro de preços localizado para o período selecionado.",
    );
  } else {
    linhas.push("Nº | Número | Tipo | Fornecedor | Total | Consumido | Saldo | % | Status");
    contratos.forEach((item, index) => {
      const vigencia = item.vigenciaFim ? ` (Vigência até ${item.vigenciaFim})` : "";
      linhas.push(
        `${index + 1} | ${safeText(item.numero)} | ${safeText(item.tipo)} | ${safeText(item.fornecedor)} | ${formatBrl(item.total)} | ${formatBrl(item.consumido)} | ${formatBrl(item.saldo)} | ${formatPercent(item.percentual)} | ${safeText(item.status)}${vigencia}`,
      );
    });
  }

  if (payload.strategicSummary?.length) {
    linhas.push("", "ANEXO — INTELIGÊNCIA GERENCIAL", ...payload.strategicSummary);
  }

  linhas.push(
    "",
    "6. DESPACHO DE ENCERRAMENTO E ASSINATURA",
    "Declaração: Os dados consolidados neste relatório foram extraídos dos registros disponíveis do Primus Gestão e estão sujeitos à conferência e validação pelos responsáveis.",
    "",
    "__________________________________________________",
    "Gestor / Fiscal de Contratos",
    "",
    "__________________________________________________",
    "Ordenador de Despesas / Secretário(a) Municipal",
  );

  return linhas.join("\n");
}

import { adicionarDiasUteis } from "@/lib/business-days";

export type PncpComplianceStatus =
  "publicado" | "em_prazo" | "atencao_prazo" | "atrasado_critico" | "nao_iniciado";

export interface DiagnosticoConformidadeContratoPncp {
  contratoId: string;
  contratoNumero: string;
  modalidade: string;
  instrumentoTipo: string;
  dataAssinatura: string;
  prazoLegalDiasUteis: number;
  dataLimitePublicacao: string | null;
  diasUteisRestantes: number | null;
  status: PncpComplianceStatus;
  numeroControlePncp?: string | null | undefined;
  dataPublicacaoPncp?: string | null | undefined;
  amparoLegal: string;
  mensagem: string;
  badgeVariant: "default" | "secondary" | "destructive" | "outline";
}

export interface DiagnosticoConformidadeProcessoPncp {
  processoId: string;
  processoNumero: string;
  modalidade: string;
  estagio: string;
  publicado: boolean;
  numeroControlePncp?: string | null | undefined;
  amparoLegal: string;
  mensagem: string;
  badgeVariant: "default" | "secondary" | "destructive" | "outline";
}

export type DiagnosticoConformidadePncp =
  DiagnosticoConformidadeContratoPncp | DiagnosticoConformidadeProcessoPncp;

export interface ResumoConformidadeCarteiraPncp {
  total: number;
  publicados: number;
  emPrazo: number;
  atencaoPrazo: number;
  atrasadosCriticos: number;
  taxaConformidadePercentual: number;
}

/**
 * Determina o prazo legal (em dias úteis) para divulgação no PNCP conforme
 * o Art. 94, incisos I e II e § 2º da Lei Federal nº 14.133/2021.
 */
export function obterPrazoLegalPublicacaoDiasUteis(
  modalidade: string,
  instrumentoTipo?: string | undefined,
): number {
  const normTipo = (instrumentoTipo ?? "").toLowerCase();
  if (normTipo.includes("aditivo")) return 10;

  const normMod = (modalidade ?? "").toLowerCase();
  if (
    normMod.includes("dispensa") ||
    normMod.includes("inexigibilidade") ||
    normMod.includes("direta")
  ) {
    return 10; // Art. 94, II da Lei 14.133/2021
  }
  return 20; // Art. 94, I da Lei 14.133/2021
}

/**
 * Calcula a data limite (YYYY-MM-DD) para publicação no PNCP a partir da data
 * de assinatura, descontando sábados, domingos e eventuais feriados.
 */
export function calcularDataLimitePublicacaoPncp(
  dataAssinaturaISO: string,
  prazoDiasUteis: number,
  feriados?: ReadonlySet<string> | undefined,
): string | null {
  if (!dataAssinaturaISO || !/^\d{4}-\d{2}-\d{2}$/.test(dataAssinaturaISO.slice(0, 10))) {
    return null;
  }
  const base = dataAssinaturaISO.slice(0, 10);
  return feriados
    ? adicionarDiasUteis(base, prazoDiasUteis, feriados)
    : adicionarDiasUteis(base, prazoDiasUteis);
}

/**
 * Conta a diferença em dias úteis entre duas datas ISO (positivo se dataFim > dataInicio,
 * negativo se dataInicio > dataFim).
 */
export function contarDiasUteisEntre(
  dataInicioISO: string,
  dataFimISO: string,
  feriados?: ReadonlySet<string> | undefined,
): number {
  const dInicio = new Date(`${dataInicioISO.slice(0, 10)}T00:00:00Z`);
  const dFim = new Date(`${dataFimISO.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(dInicio.getTime()) || !Number.isFinite(dFim.getTime())) {
    return 0;
  }
  if (dInicio.getTime() === dFim.getTime()) return 0;

  const inverter = dInicio > dFim;
  const start = new Date(inverter ? dFim : dInicio);
  const target = new Date(inverter ? dInicio : dFim);

  let dias = 0;
  let guard = 0;
  while (start < target && guard < 1000) {
    guard += 1;
    start.setUTCDate(start.getUTCDate() + 1);
    const w = start.getUTCDay();
    if (w === 0 || w === 6) continue;
    const iso = start.toISOString().slice(0, 10);
    if (feriados?.has(iso)) continue;
    dias += 1;
  }

  return inverter ? -dias : dias;
}

/**
 * Calcula os dias úteis restantes até a data limite do PNCP (positivo = restante,
 * negativo = atraso).
 */
export function calcularDiasUteisRestantesPncp(
  dataLimiteISO: string,
  dataReferenciaISO: string,
  feriados?: ReadonlySet<string> | undefined,
): number {
  return contarDiasUteisEntre(dataReferenciaISO, dataLimiteISO, feriados);
}

/**
 * Diagnostica a conformidade jurídica e o risco de ineficácia (Art. 94, § 1º)
 * de um contrato ou termo aditivo frente ao PNCP.
 */
export function diagnosticarConformidadeContratoPncp(params: {
  contratoId: string;
  contratoNumero: string;
  modalidade: string;
  instrumentoTipo?: string | undefined;
  dataAssinatura?: string | null | undefined;
  numeroControlePncp?: string | null | undefined;
  dataPublicacaoPncp?: string | null | undefined;
  dataReferenciaISO?: string | undefined;
  feriados?: ReadonlySet<string> | undefined;
}): DiagnosticoConformidadeContratoPncp {
  const isPublicado = Boolean(
    (params.numeroControlePncp && params.numeroControlePncp.trim().length > 0) ||
    (params.dataPublicacaoPncp && params.dataPublicacaoPncp.trim().length > 0),
  );

  const prazoLegal = obterPrazoLegalPublicacaoDiasUteis(params.modalidade, params.instrumentoTipo);

  const amparo =
    prazoLegal === 10
      ? "Art. 94, II da Lei 14.133/2021 (10 dias úteis — Contratação Direta / Aditivo)"
      : "Art. 94, I da Lei 14.133/2021 (20 dias úteis — Licitação)";

  if (isPublicado) {
    return {
      contratoId: params.contratoId,
      contratoNumero: params.contratoNumero,
      modalidade: params.modalidade,
      instrumentoTipo: params.instrumentoTipo ?? "contrato",
      dataAssinatura: params.dataAssinatura ?? "",
      prazoLegalDiasUteis: prazoLegal,
      dataLimitePublicacao: null,
      diasUteisRestantes: null,
      status: "publicado",
      numeroControlePncp: params.numeroControlePncp,
      dataPublicacaoPncp: params.dataPublicacaoPncp,
      amparoLegal: amparo,
      mensagem: `Publicado oficialmente no PNCP (Controle: ${params.numeroControlePncp || "Registrado"}). Eficácia plena garantida.`,
      badgeVariant: "default",
    };
  }

  if (!params.dataAssinatura) {
    return {
      contratoId: params.contratoId,
      contratoNumero: params.contratoNumero,
      modalidade: params.modalidade,
      instrumentoTipo: params.instrumentoTipo ?? "contrato",
      dataAssinatura: "",
      prazoLegalDiasUteis: prazoLegal,
      dataLimitePublicacao: null,
      diasUteisRestantes: null,
      status: "nao_iniciado",
      amparoLegal: amparo,
      mensagem: "Contrato aguardando data de assinatura para abertura da contagem do prazo legal.",
      badgeVariant: "outline",
    };
  }

  const dataLimite = calcularDataLimitePublicacaoPncp(
    params.dataAssinatura,
    prazoLegal,
    params.feriados,
  );

  const hoje = params.dataReferenciaISO ?? new Date().toISOString().slice(0, 10);
  const diasRestantes = dataLimite ? contarDiasUteisEntre(hoje, dataLimite, params.feriados) : 0;

  if (diasRestantes < 0) {
    return {
      contratoId: params.contratoId,
      contratoNumero: params.contratoNumero,
      modalidade: params.modalidade,
      instrumentoTipo: params.instrumentoTipo ?? "contrato",
      dataAssinatura: params.dataAssinatura,
      prazoLegalDiasUteis: prazoLegal,
      dataLimitePublicacao: dataLimite,
      diasUteisRestantes: diasRestantes,
      status: "atrasado_critico",
      amparoLegal: amparo,
      mensagem: `Atraso de ${Math.abs(diasRestantes)} dia(s) úteis para publicação no PNCP (prazo expirou em ${dataLimite}). Risco de ineficácia do contrato (Art. 94, § 1º).`,
      badgeVariant: "destructive",
    };
  }

  if (diasRestantes <= 3) {
    return {
      contratoId: params.contratoId,
      contratoNumero: params.contratoNumero,
      modalidade: params.modalidade,
      instrumentoTipo: params.instrumentoTipo ?? "contrato",
      dataAssinatura: params.dataAssinatura,
      prazoLegalDiasUteis: prazoLegal,
      dataLimitePublicacao: dataLimite,
      diasUteisRestantes: diasRestantes,
      status: "atencao_prazo",
      amparoLegal: amparo,
      mensagem: `Atenção: restam apenas ${diasRestantes} dia(s) úteis para publicação no PNCP (limite: ${dataLimite}).`,
      badgeVariant: "secondary",
    };
  }

  return {
    contratoId: params.contratoId,
    contratoNumero: params.contratoNumero,
    modalidade: params.modalidade,
    instrumentoTipo: params.instrumentoTipo ?? "contrato",
    dataAssinatura: params.dataAssinatura,
    prazoLegalDiasUteis: prazoLegal,
    dataLimitePublicacao: dataLimite,
    diasUteisRestantes: diasRestantes,
    status: "em_prazo",
    amparoLegal: amparo,
    mensagem: `Dentro do prazo legal: ${diasRestantes} dia(s) úteis restantes até ${dataLimite}.`,
    badgeVariant: "outline",
  };
}

/**
 * Avalia a publicidade prévia do edital/aviso de contratação direta no PNCP
 * conforme os Arts. 54 e 174 da Lei nº 14.133/2021.
 */
export function diagnosticarConformidadeProcessoPncp(params: {
  processoId: string;
  processoNumero: string;
  modalidade: string;
  estagio: string;
  numeroControlePncp?: string | null | undefined;
}): DiagnosticoConformidadeProcessoPncp {
  const publicado = Boolean(
    params.numeroControlePncp && params.numeroControlePncp.trim().length > 0,
  );
  const normMod = (params.modalidade ?? "").toLowerCase();
  const isDireta =
    normMod.includes("dispensa") ||
    normMod.includes("inexigibilidade") ||
    normMod.includes("direta");

  const amparoLegal = isDireta
    ? "Art. 75, § 3º c/c Art. 174 da Lei nº 14.133/2021 (Aviso de Contratação Direta)"
    : "Art. 54 c/c Art. 174 da Lei nº 14.133/2021 (Divulgação de Edital e Anexos no PNCP)";

  if (publicado) {
    return {
      processoId: params.processoId,
      processoNumero: params.processoNumero,
      modalidade: params.modalidade,
      estagio: params.estagio,
      publicado: true,
      numeroControlePncp: params.numeroControlePncp,
      amparoLegal,
      mensagem: `Edital/Aviso divulgado no PNCP (Controle: ${params.numeroControlePncp}).`,
      badgeVariant: "default",
    };
  }

  return {
    processoId: params.processoId,
    processoNumero: params.processoNumero,
    modalidade: params.modalidade,
    estagio: params.estagio,
    publicado: false,
    numeroControlePncp: params.numeroControlePncp,
    amparoLegal,
    mensagem: "Divulgação prévia do edital/aviso no PNCP ainda não registrada para este processo.",
    badgeVariant: "outline",
  };
}

/**
 * Consolida os indicadores de conformidade PNCP para toda a carteira de contratos.
 */
export function resumirConformidadeCarteiraPncp(
  diagnosticos: DiagnosticoConformidadeContratoPncp[],
): ResumoConformidadeCarteiraPncp {
  const total = diagnosticos.length;
  let publicados = 0;
  let emPrazo = 0;
  let atencaoPrazo = 0;
  let atrasadosCriticos = 0;

  for (const d of diagnosticos) {
    if (d.status === "publicado") publicados += 1;
    else if (d.status === "em_prazo") emPrazo += 1;
    else if (d.status === "atencao_prazo") atencaoPrazo += 1;
    else if (d.status === "atrasado_critico") atrasadosCriticos += 1;
  }

  const conformes = publicados + emPrazo;
  const taxa = total > 0 ? Math.round((conformes / total) * 100) : 100;

  return {
    total,
    publicados,
    emPrazo,
    atencaoPrazo,
    atrasadosCriticos,
    taxaConformidadePercentual: taxa,
  };
}

import { diasAte, nivelAlerta, type NivelAlerta } from "@/lib/contratacao";
import {
  obterDadosInteligenciaSaude,
  type DadosSaudeMunicipal,
} from "@/lib/public-health-intelligence";

export type NivelRiscoGestao = "estavel" | "alerta" | "critico";

export interface ContratoRadarInput {
  id: string;
  number?: string | null | undefined;
  end_date: string | null;
  status: string;
  total_value?: number | null | undefined;
}

export interface FaixaAlertaContratos {
  nivel: NivelAlerta;
  total: number;
  valorTotal: number;
}

export interface ResumoRadarGestor {
  saude: DadosSaudeMunicipal;
  contratos: {
    totalVigentes: number;
    valorTotalVigente: number;
    vencidos: FaixaAlertaContratos;
    dias30: FaixaAlertaContratos;
    dias60: FaixaAlertaContratos;
    dias90: FaixaAlertaContratos;
    dias120: FaixaAlertaContratos;
    dias180: FaixaAlertaContratos;
    emDia: FaixaAlertaContratos;
    totalEmRiscoImediato: number; // vencidos + dias30
  };
  processosParadosTotal: number | null;
  riscoGeral: NivelRiscoGestao;
  diagnosticoExecutivo: string;
}

export interface ConsolidarRadarParams {
  tenant?:
    | {
        id?: string | undefined;
        trade_name?: string | null | undefined;
        manager_name?: string | null | undefined;
        ibge_code?: string | null | undefined;
      }
    | null
    | undefined;
  contratos?: readonly ContratoRadarInput[] | null | undefined;
  processosParadosTotal?: number | null | undefined;
  dataBaseISO?: string | undefined;
}

function parseDataBase(dataBaseISO?: string): Date {
  const clean = dataBaseISO?.trim().slice(0, 10);
  if (clean && /^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return new Date(`${clean}T12:00:00`);
  }
  return new Date();
}

function safeValor(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Classifica o nível de risco executivo da gestão com base na régua contratual,
 * cumprimento constitucional da EC 29/2000 (SIOPS 15%) e gargalos de processos.
 */
export function classificarRiscoGestao(params: {
  contratosVencidos: number;
  contratos30Dias: number;
  cumpreLimiteSiops: boolean | null;
  processosParados: number | null;
}): NivelRiscoGestao {
  if (
    params.contratosVencidos > 0 ||
    params.cumpreLimiteSiops === false ||
    (params.processosParados ?? 0) >= 5
  ) {
    return "critico";
  }

  if (
    params.contratos30Dias > 0 ||
    (params.processosParados ?? 0) > 0 ||
    params.processosParados === null ||
    params.cumpreLimiteSiops === null
  ) {
    return "alerta";
  }

  return "estavel";
}

/**
 * Gera síntese textual executiva voltada ao Secretário(a) / Prefeito(a),
 * destacando prioridades da semana sob a Lei nº 14.133/2021 e EC nº 29/2000.
 */
export function gerarDiagnosticoExecutivo(params: {
  risco: NivelRiscoGestao;
  contratosVencidos: number;
  contratos30: number;
  cumpreSiops: boolean | null;
  percentualSiops: number | null;
  processosParados: number | null;
}): string {
  const percFmt = params.percentualSiops?.toFixed(1).replace(".", ",");
  const saudeNaoVerificada =
    "SIOPS/FNS ainda não homologados; não é possível atestar conformidade fiscal";
  const prioridades: string[] = [];

  if (params.contratosVencidos > 0) {
    prioridades.push(
      `${params.contratosVencidos} contrato(s) vencido(s) exigindo regularização ou encerramento imediato para evitar execução sem cobertura`,
    );
  }
  if (params.contratos30 > 0) {
    prioridades.push(
      `${params.contratos30} contrato(s) vencendo em até 30 dias — priorizar termos aditivos de prorrogação (Art. 106/107 da Lei nº 14.133/2021) ou nova licitação`,
    );
  }
  if (params.cumpreSiops === false && percFmt !== undefined) {
    prioridades.push(
      `aplicação em ASPS/SIOPS em ${percFmt}% (abaixo do mínimo constitucional de 15,0% da EC nº 29/2000)`,
    );
  }
  if (params.processosParados !== null && params.processosParados > 0) {
    prioridades.push(
      `${params.processosParados} processo(s) estagnado(s) aguardando despacho ou saneamento`,
    );
  }

  if (params.cumpreSiops === null) prioridades.push(saudeNaoVerificada);
  if (params.processosParados === null) prioridades.push("indicadores de processos indisponíveis");

  if (params.risco === "critico") {
    return `Atenção imediata da gestão: ${prioridades.join("; ")}. Recomenda-se despacho prioritário ainda nesta semana.`;
  }

  if (params.risco === "alerta") {
    return `Monitoramento preventivo ativo: ${prioridades.join("; ")}.${params.cumpreSiops === true ? ` Aplicação em Saúde (SIOPS) informada em ${percFmt}% frente ao mínimo constitucional de 15,0%.` : ""}`;
  }

  return `Cenário de governança estável: nenhum contrato vencido ou crítico em 30 dias, fluxo processual regular e aplicação constitucional em ASPS/SIOPS mantida em ${percFmt}% (mínimo de 15,0% cumprido).`;
}

/**
 * Consolida os indicadores estratégicos do Radar do Gestor Executivo.
 */
export function consolidarRadarGestor(params: ConsolidarRadarParams): ResumoRadarGestor {
  const codIbge = params.tenant?.ibge_code?.trim();
  const municipio = params.tenant?.trade_name?.trim();
  const anoBase = params.dataBaseISO?.trim().slice(0, 4);
  const exercicio = anoBase && /^\d{4}$/.test(anoBase) ? Number(anoBase) : undefined;

  const saude = obterDadosInteligenciaSaude({
    ...(codIbge ? { codIbge } : {}),
    ...(municipio ? { municipio } : {}),
    ...(exercicio ? { exercicio } : {}),
  });

  const hoje = parseDataBase(params.dataBaseISO);
  const faixas: Record<NivelAlerta, FaixaAlertaContratos> = {
    vencido: { nivel: "vencido", total: 0, valorTotal: 0 },
    "30": { nivel: "30", total: 0, valorTotal: 0 },
    "60": { nivel: "60", total: 0, valorTotal: 0 },
    "90": { nivel: "90", total: 0, valorTotal: 0 },
    "120": { nivel: "120", total: 0, valorTotal: 0 },
    "180": { nivel: "180", total: 0, valorTotal: 0 },
    ok: { nivel: "ok", total: 0, valorTotal: 0 },
  };

  let totalVigentes = 0;
  let valorTotalVigente = 0;

  for (const c of params.contratos ?? []) {
    if (c.status !== "vigente") continue;
    const valor = safeValor(c.total_value);
    totalVigentes += 1;
    valorTotalVigente += valor;

    const nivel: NivelAlerta = c.end_date ? nivelAlerta(diasAte(c.end_date, hoje)) : "ok";
    faixas[nivel].total += 1;
    faixas[nivel].valorTotal += valor;
  }

  const processosParadosTotal =
    params.processosParadosTotal === null
      ? null
      : Math.max(0, Math.trunc(params.processosParadosTotal ?? 0));
  const riscoGeral = classificarRiscoGestao({
    contratosVencidos: faixas.vencido.total,
    contratos30Dias: faixas["30"].total,
    cumpreLimiteSiops: saude.origemDados === "informado" ? saude.siops.cumpreLimite : null,
    processosParados: processosParadosTotal,
  });

  const diagnosticoExecutivo = gerarDiagnosticoExecutivo({
    risco: riscoGeral,
    contratosVencidos: faixas.vencido.total,
    contratos30: faixas["30"].total,
    cumpreSiops: saude.origemDados === "informado" ? saude.siops.cumpreLimite : null,
    percentualSiops: saude.origemDados === "informado" ? saude.siops.percentualAplicado : null,
    processosParados: processosParadosTotal,
  });

  return {
    saude,
    contratos: {
      totalVigentes,
      valorTotalVigente,
      vencidos: faixas.vencido,
      dias30: faixas["30"],
      dias60: faixas["60"],
      dias90: faixas["90"],
      dias120: faixas["120"],
      dias180: faixas["180"],
      emDia: faixas.ok,
      totalEmRiscoImediato: faixas.vencido.total + faixas["30"].total,
    },
    processosParadosTotal,
    riscoGeral,
    diagnosticoExecutivo,
  };
}

// =============================================================================
// reports-metrics-helper.ts — Motor de Cálculo de Indicadores Executivos & BI
// Primus Gestão — Central de Relatórios Executivos (/relatorios)
// =============================================================================

export interface ProcessoResumo {
  id: string;
  estimated_total: number | null;
  status: string;
}

export interface ContratoResumo {
  id: string;
  supplier_name: string;
  total_value: number;
  status: string;
}

export interface MovimentoOFResumo {
  contract_id: string;
  /** Quantidade consumida/estornada. Usado em conjunto com unit_price para calcular subtotal. */
  quantity?: number | null;
  /** Preço unitário. Usado em conjunto com quantity para calcular subtotal. */
  unit_price?: number | null;
  /**
   * Valor total pré-calculado. Quando presente, tem precedência sobre quantity * unit_price.
   * Supabase retorna este campo diretamente via SELECT total_value.
   */
  total_value?: number | null;
  movement_type: "consumption" | "reversal" | "adjustment";
  notes?: string | null;
  created_at?: string | null;
}

export interface MetricasBI {
  totalContratado: number;
  totalExecutadoOF: number;
  saldoRestante: number;
  percentualExecucao: number;
  totalContratosAtivos: number;
  rankingFornecedores: { fornecedor: string; valorTotal: number; qtdContratos: number }[];
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calcularMetricasBI(
  contratos: ContratoResumo[],
  movimentos: MovimentoOFResumo[],
): MetricasBI {
  const contratosAtivos = contratos.filter((c) => c.status === "active" || c.status === "vigente");
  const activeContractIds = new Set(contratosAtivos.map((c) => c.id));
  const totalContratado = roundMoney(
    contratosAtivos.reduce((acc, c) => acc + (Number(c.total_value) || 0), 0),
  );

  // Soma consumos líquidos (descontando estornos / reversals) apenas dos contratos na base ativa apurada
  let executedRaw = 0;
  for (const m of movimentos) {
    if (contratosAtivos.length > 0 && !activeContractIds.has(m.contract_id)) continue;
    // total_value tem precedência (vem do banco); fallback: quantity * unit_price
    const subtotal =
      m.total_value != null
        ? Number(m.total_value) || 0
        : (Number(m.quantity) || 0) * (Number(m.unit_price) || 0);
    if (m.movement_type === "consumption") {
      executedRaw += subtotal;
    } else if (m.movement_type === "reversal") {
      executedRaw -= subtotal;
    }
  }
  const totalExecutadoOF = roundMoney(Math.max(0, executedRaw));
  const saldoRestante = roundMoney(Math.max(0, totalContratado - totalExecutadoOF));
  const percentualExecucao = totalContratado > 0 ? (totalExecutadoOF / totalContratado) * 100 : 0;

  // Agrupamento por fornecedor (considerando contratos da base filtrada ativa)
  const mapaFornecedor: Record<string, { valorTotal: number; qtdContratos: number }> = {};
  for (const c of contratosAtivos) {
    const nome = c.supplier_name?.trim() || "Fornecedor não identificado";
    if (!mapaFornecedor[nome]) {
      mapaFornecedor[nome] = { valorTotal: 0, qtdContratos: 0 };
    }
    mapaFornecedor[nome].valorTotal = roundMoney(
      mapaFornecedor[nome].valorTotal + (Number(c.total_value) || 0),
    );
    mapaFornecedor[nome].qtdContratos += 1;
  }

  const rankingFornecedores = Object.entries(mapaFornecedor)
    .map(([fornecedor, dados]) => ({
      fornecedor,
      valorTotal: dados.valorTotal,
      qtdContratos: dados.qtdContratos,
    }))
    .sort((a, b) => b.valorTotal - a.valorTotal)
    .slice(0, 5);

  return {
    totalContratado,
    totalExecutadoOF,
    saldoRestante,
    percentualExecucao: Number(percentualExecucao.toFixed(1)),
    totalContratosAtivos: contratosAtivos.length,
    rankingFornecedores,
  };
}

export interface DistribuicaoInstrumento {
  tipo: string;
  rotulo: string;
  quantidade: number;
  valorTotal: number;
  percentualValor: number;
  percentualQtd: number;
}

export const ROTULOS_INSTRUMENTO_BI: Record<string, string> = {
  contrato: "Contrato",
  ata_registro_precos: "Ata de Registro de Preços",
  termo_credenciamento: "Termo de Credenciamento",
  ordem_fornecimento: "Ordem de Fornecimento",
  outro: "Outro",
};

export function calcularDistribuicaoInstrumentos(
  contratos: Array<{
    instrument_type?: string | null;
    total_value: number;
    status: string;
  }>,
): DistribuicaoInstrumento[] {
  if (contratos.length === 0) return [];

  const ativos = contratos.filter((c) => c.status === "active" || c.status === "vigente");
  const base = ativos.length > 0 ? ativos : contratos;

  const mapa = new Map<string, { quantidade: number; valorTotal: number }>();

  for (const c of base) {
    const raw = c.instrument_type?.trim() ?? "";
    const tipo = raw && Object.hasOwn(ROTULOS_INSTRUMENTO_BI, raw) ? raw : "outro";
    const atual = mapa.get(tipo) ?? { quantidade: 0, valorTotal: 0 };
    const valor = Number.isFinite(Number(c.total_value)) ? Math.max(0, Number(c.total_value)) : 0;
    mapa.set(tipo, {
      quantidade: atual.quantidade + 1,
      valorTotal: roundMoney(atual.valorTotal + valor),
    });
  }

  const totalValorGeral = Array.from(mapa.values()).reduce((acc, item) => acc + item.valorTotal, 0);
  const totalQtdGeral = base.length;

  return Array.from(mapa.entries())
    .map(([tipo, dados]) => ({
      tipo,
      rotulo: ROTULOS_INSTRUMENTO_BI[tipo] ?? "Outro",
      quantidade: dados.quantidade,
      valorTotal: dados.valorTotal,
      percentualValor:
        totalValorGeral > 0 ? Number(((dados.valorTotal / totalValorGeral) * 100).toFixed(1)) : 0,
      percentualQtd:
        totalQtdGeral > 0 ? Number(((dados.quantidade / totalQtdGeral) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.valorTotal - a.valorTotal);
}

export interface EvolucaoMensalConsumo {
  mesAno: string; // Formato "2026-05"
  rotulo: string; // Formato "Mai/26"
  consumoLiquido: number;
  acumulado: number;
}

const MESES_PT_ABREV = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

function extrairMesAno(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;

  const isoPrefix = /^(\d{4})-(\d{2})/.exec(trimmed);
  if (isoPrefix) {
    const monthNum = Number(isoPrefix[2]);
    if (monthNum >= 1 && monthNum <= 12) {
      return `${isoPrefix[1]}-${isoPrefix[2]}`;
    }
  }

  const year = parsed.getUTCFullYear();
  const month = String(parsed.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatarRotuloMesAno(mesAno: string): string {
  const [anoStr, mesStr] = mesAno.split("-");
  const mesIdx = Number(mesStr) - 1;
  const mesNome = MESES_PT_ABREV[mesIdx] ?? mesStr;
  const anoCurto = (anoStr ?? "").slice(-2);
  return `${mesNome}/${anoCurto}`;
}

export function calcularEvolucaoMensalConsumo(
  movimentos: MovimentoOFResumo[],
  limiteMeses: number = 6,
): EvolucaoMensalConsumo[] {
  if (movimentos.length === 0) return [];

  const porMes = new Map<string, number>();

  for (const m of movimentos) {
    const mesAno = extrairMesAno(m.created_at);
    if (!mesAno) continue;

    const subtotal =
      m.total_value != null
        ? Number(m.total_value) || 0
        : (Number(m.quantity) || 0) * (Number(m.unit_price) || 0);
    if (!Number.isFinite(subtotal)) continue;

    const atual = porMes.get(mesAno) ?? 0;
    if (m.movement_type === "consumption" || m.movement_type === "adjustment") {
      porMes.set(mesAno, roundMoney(atual + subtotal));
    } else if (m.movement_type === "reversal") {
      porMes.set(mesAno, roundMoney(atual - subtotal));
    }
  }

  if (porMes.size === 0) return [];

  const mesesOrdenados = Array.from(porMes.keys()).sort((a, b) => a.localeCompare(b));
  const limite = Math.max(1, Math.trunc(limiteMeses));
  const recorte = mesesOrdenados.slice(-limite);

  let acumulado = 0;
  return recorte.map((mesAno) => {
    const consumoLiquido = porMes.get(mesAno) ?? 0;
    acumulado = roundMoney(Math.max(0, acumulado + consumoLiquido));
    return {
      mesAno,
      rotulo: formatarRotuloMesAno(mesAno),
      consumoLiquido,
      acumulado,
    };
  });
}

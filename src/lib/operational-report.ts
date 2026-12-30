/**
 * Relatório operacional de Relatórios & BI: fornecedores, saldo e vencimentos.
 *
 * Semântica (não confundir):
 *  - Saldo restante (OF) = valor vigente − executado líquido em Ordens de
 *    Fornecimento (consumo − estorno, por contrato, nunca abaixo de zero o
 *    executado). Pode ficar negativo quando o executado passa do valor:
 *    é o excedido, mostrado como tal, nunca escondido em zero.
 *  - Saldo financeiro = valor vigente − empenhos ativos. Só existe com base
 *    de empenhos completa (todo contrato vigente do recorte com empenho
 *    registrado). Sem base, é null/indisponível — nunca o valor cheio
 *    inventado como se nada estivesse empenhado.
 *
 * Tudo aqui é cálculo puro sobre o recorte já filtrado e já segregado de
 * dados de teste pela tela; nenhuma lista é truncada (sem Top 5).
 */

export interface OperationalContract {
  id: string;
  number: string;
  object: string | null;
  instrument_type: string | null;
  total_value: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
  supplier_id: string | null;
  supplier_name: string;
  manager_name?: string | null;
  inspector_name?: string | null;
}

export interface OperationalMovement {
  contract_id: string;
  quantity?: number | null;
  unit_price?: number | null;
  total_value?: number | null;
  movement_type: string;
}

export interface OperationalCommitment {
  contract_id: string;
  amount: number;
  status: string;
}

export type FaixaVencimento =
  "vencido" | "ate30" | "31_60" | "61_90" | "91_180" | "acima180" | "sem_data";

export type FiltroFaixaVencimento = "todos" | FaixaVencimento;

export const FAIXA_VENCIMENTO_ROTULOS: Record<FaixaVencimento, string> = {
  vencido: "Vencido",
  ate30: "Vence em até 30 dias",
  "31_60": "Vence em 31–60 dias",
  "61_90": "Vence em 61–90 dias",
  "91_180": "Vence em 91–180 dias",
  acima180: "Vence acima de 180 dias",
  sem_data: "Sem data de fim",
};

export type OrdenacaoFornecedor = "saldo" | "valor" | "vencimento" | "nome";
export type OrdenacaoVencimento = "vencimento" | "saldo" | "valor" | "fornecedor";

export interface OperationalFilters {
  busca: string;
  periodo: "todos" | "ano_atual" | "12m";
  status: string;
  instrumento: string;
  /** Chave do fornecedor: id, ou `nome:<nome>` quando sem id. "todos" = sem filtro. */
  fornecedor: string;
  faixaVencimento: FiltroFaixaVencimento;
  /** Hoje local ISO (yyyy-mm-dd), para período e faixas. */
  hoje: string;
}

const cents = (value: number) => Math.round((Number(value) || 0) * 100);
const money = (value: number) => value / 100;

export function isVigente(contract: { status: string }): boolean {
  return contract.status === "active" || contract.status === "vigente";
}

export function supplierKey(contract: OperationalContract): string {
  return contract.supplier_id ?? `nome:${contract.supplier_name}`;
}

/** Dias até o fim da vigência (negativo = vencido). null sem data válida. */
export function diasRestantes(endDate: string | null, hoje: string): number | null {
  if (!endDate) return null;
  const fim = Date.parse(`${endDate.slice(0, 10)}T00:00:00Z`);
  const base = Date.parse(`${hoje.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(fim) || Number.isNaN(base)) return null;
  return Math.round((fim - base) / 86_400_000);
}

export function faixaVencimento(endDate: string | null, hoje: string): FaixaVencimento {
  const dias = diasRestantes(endDate, hoje);
  if (dias === null) return "sem_data";
  if (dias < 0) return "vencido";
  if (dias <= 30) return "ate30";
  if (dias <= 60) return "31_60";
  if (dias <= 90) return "61_90";
  if (dias <= 180) return "91_180";
  return "acima180";
}

/** Aplica busca/período/situação/instrumento/fornecedor/faixa ao recorte. */
export function filterOperationalContracts<T extends OperationalContract>(
  contracts: readonly T[],
  filters: OperationalFilters,
): T[] {
  const anoAtual = filters.hoje.slice(0, 4);
  const limiteAnoAtual = `${anoAtual}-01-01`;
  const limite12m = new Date(Date.parse(`${filters.hoje}T00:00:00Z`) - 365 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const termo = filters.busca.trim().toLocaleLowerCase("pt-BR");

  return contracts.filter((c) => {
    if (filters.periodo === "ano_atual" && (!c.start_date || c.start_date < limiteAnoAtual))
      return false;
    if (filters.periodo === "12m" && (!c.start_date || c.start_date < limite12m)) return false;

    if (filters.status === "vigentes") {
      if (!isVigente(c)) return false;
    } else if (filters.status !== "todos" && c.status !== filters.status) {
      return false;
    }

    if (filters.instrumento !== "todos" && c.instrument_type !== filters.instrumento) return false;
    if (filters.fornecedor !== "todos" && supplierKey(c) !== filters.fornecedor) return false;
    if (
      filters.faixaVencimento !== "todos" &&
      faixaVencimento(c.end_date, filters.hoje) !== filters.faixaVencimento
    )
      return false;

    if (!termo) return true;
    return [c.number, c.supplier_name, c.object]
      .filter(Boolean)
      .some((v) => String(v).toLocaleLowerCase("pt-BR").includes(termo));
  });
}

/**
 * Executado líquido em OF por contrato: consumo − estorno, com piso zero por
 * contrato (estorno maior que o consumo não vira crédito inventado).
 */
export function executadoOfPorContrato(
  movements: readonly OperationalMovement[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of movements) {
    if (!m.contract_id) continue;
    const subtotal =
      m.total_value != null
        ? Number(m.total_value)
        : (Number(m.quantity) || 0) * (Number(m.unit_price) || 0);
    if (!Number.isFinite(subtotal)) continue;
    const atual = map.get(m.contract_id) ?? 0;
    if (m.movement_type === "consumption") map.set(m.contract_id, atual + cents(subtotal));
    else if (m.movement_type === "reversal") map.set(m.contract_id, atual - cents(subtotal));
  }
  for (const [k, v] of map.entries()) map.set(k, money(Math.max(0, v)));
  return map;
}

function commitmentIndex(commitments: readonly OperationalCommitment[] | null) {
  const porContrato = new Map<string, { registros: number; ativo: number }>();
  for (const item of commitments ?? []) {
    const atual = porContrato.get(item.contract_id) ?? { registros: 0, ativo: 0 };
    atual.registros += 1;
    if (item.status === "active") atual.ativo += cents(item.amount);
    porContrato.set(item.contract_id, atual);
  }
  return porContrato;
}

export interface SupplierBalanceRow {
  key: string;
  supplierId: string | null;
  fornecedor: string;
  contratosVigentes: number;
  valorVigente: number;
  executadoOf: number;
  /** Valor vigente − executado OF; negativo = executado acima do valor. */
  saldoRestanteOf: number;
  excedidoOf: number;
  percentualExecutado: number;
  percentualDisponivel: number;
  /** Só com base completa; null quando incompleta/indisponível. */
  empenhadoAtivo: number | null;
  saldoFinanceiro: number | null;
  baseEmpenhosCompleta: boolean;
  contratosComBase: number;
  /** Fim de vigência mais próximo (o mais urgente) entre os vigentes. */
  proximoVencimento: string | null;
  diasProximoVencimento: number | null;
  vencidos: number;
  vencemAte90: number;
  semData: number;
}

export interface SupplierBalanceTotals {
  fornecedores: number;
  contratosVigentes: number;
  valorVigente: number;
  executadoOf: number;
  saldoRestanteOf: number;
  percentualExecutado: number;
  percentualDisponivel: number;
  empenhadoAtivo: number | null;
  saldoFinanceiro: number | null;
  baseEmpenhosCompleta: boolean;
  contratosComBase: number;
  vencidos: number;
  vencemAte90: number;
}

/**
 * Saldo por fornecedor sobre os contratos VIGENTES do recorte, lista completa.
 * `commitments: null` sinaliza fonte indisponível: saldo financeiro null em
 * todas as linhas, sem derrubar o saldo OF.
 */
export function buildSupplierBalances(
  contracts: readonly OperationalContract[],
  movements: readonly OperationalMovement[],
  commitments: readonly OperationalCommitment[] | null,
  hoje: string,
  ordenacao: OrdenacaoFornecedor = "saldo",
): { rows: SupplierBalanceRow[]; totals: SupplierBalanceTotals } {
  const executado = executadoOfPorContrato(movements);
  const empenhos = commitmentIndex(commitments);
  const vigentes = contracts.filter(isVigente);

  const grupos = new Map<string, OperationalContract[]>();
  for (const c of vigentes) {
    const key = supplierKey(c);
    const lista = grupos.get(key) ?? [];
    lista.push(c);
    grupos.set(key, lista);
  }

  const rows: SupplierBalanceRow[] = [...grupos.entries()].map(([key, lista]) => {
    const valor = lista.reduce((acc, c) => acc + cents(c.total_value), 0);
    const exec = lista.reduce((acc, c) => acc + cents(executado.get(c.id) ?? 0), 0);
    const saldo = valor - exec;
    const comBase = lista.filter((c) => (empenhos.get(c.id)?.registros ?? 0) > 0).length;
    const baseCompleta = commitments !== null && lista.length > 0 && comBase === lista.length;
    const empenhado = lista.reduce((acc, c) => acc + (empenhos.get(c.id)?.ativo ?? 0), 0);
    const fins = lista
      .map((c) => c.end_date)
      .filter((d): d is string => Boolean(d))
      .sort();
    const proximo = fins[0] ?? null;
    const dias = lista.map((c) => diasRestantes(c.end_date, hoje));
    return {
      key,
      supplierId: lista[0]?.supplier_id ?? null,
      fornecedor: lista[0]?.supplier_name || "Fornecedor não informado",
      contratosVigentes: lista.length,
      valorVigente: money(valor),
      executadoOf: money(exec),
      saldoRestanteOf: money(saldo),
      excedidoOf: money(Math.max(0, -saldo)),
      percentualExecutado: valor > 0 ? Number(((exec / valor) * 100).toFixed(1)) : 0,
      percentualDisponivel: valor > 0 ? Number(((saldo / valor) * 100).toFixed(1)) : 0,
      empenhadoAtivo: baseCompleta ? money(empenhado) : null,
      saldoFinanceiro: baseCompleta ? money(valor - empenhado) : null,
      baseEmpenhosCompleta: baseCompleta,
      contratosComBase: comBase,
      proximoVencimento: proximo,
      diasProximoVencimento: diasRestantes(proximo, hoje),
      vencidos: dias.filter((d) => d !== null && d < 0).length,
      vencemAte90: dias.filter((d) => d !== null && d >= 0 && d <= 90).length,
      semData: dias.filter((d) => d === null).length,
    };
  });

  const porNome = (a: SupplierBalanceRow, b: SupplierBalanceRow) =>
    a.fornecedor.localeCompare(b.fornecedor, "pt-BR");
  rows.sort((a, b) => {
    if (ordenacao === "valor") return b.valorVigente - a.valorVigente || porNome(a, b);
    if (ordenacao === "nome") return porNome(a, b);
    if (ordenacao === "vencimento") {
      if (a.proximoVencimento === b.proximoVencimento) return porNome(a, b);
      if (!a.proximoVencimento) return 1;
      if (!b.proximoVencimento) return -1;
      return a.proximoVencimento.localeCompare(b.proximoVencimento);
    }
    return b.saldoRestanteOf - a.saldoRestanteOf || porNome(a, b);
  });

  const valorTotal = rows.reduce((acc, r) => acc + cents(r.valorVigente), 0);
  const execTotal = rows.reduce((acc, r) => acc + cents(r.executadoOf), 0);
  const saldoTotal = valorTotal - execTotal;
  const contratosVigentes = rows.reduce((acc, r) => acc + r.contratosVigentes, 0);
  const contratosComBase = rows.reduce((acc, r) => acc + r.contratosComBase, 0);
  const baseCompleta =
    commitments !== null && contratosVigentes > 0 && contratosComBase === contratosVigentes;
  const empenhadoTotal = baseCompleta
    ? rows.reduce((acc, r) => acc + cents(r.empenhadoAtivo ?? 0), 0)
    : null;

  return {
    rows,
    totals: {
      fornecedores: rows.length,
      contratosVigentes,
      valorVigente: money(valorTotal),
      executadoOf: money(execTotal),
      saldoRestanteOf: money(saldoTotal),
      percentualExecutado: valorTotal > 0 ? Number(((execTotal / valorTotal) * 100).toFixed(1)) : 0,
      percentualDisponivel:
        valorTotal > 0 ? Number(((saldoTotal / valorTotal) * 100).toFixed(1)) : 0,
      empenhadoAtivo: empenhadoTotal === null ? null : money(empenhadoTotal),
      saldoFinanceiro: empenhadoTotal === null ? null : money(valorTotal - empenhadoTotal),
      baseEmpenhosCompleta: baseCompleta,
      contratosComBase,
      vencidos: rows.reduce((acc, r) => acc + r.vencidos, 0),
      vencemAte90: rows.reduce((acc, r) => acc + r.vencemAte90, 0),
    },
  };
}

export interface ExpiryRow {
  contractId: string;
  numero: string;
  instrumento: string | null;
  fornecedor: string;
  objeto: string | null;
  status: string;
  vigente: boolean;
  fimVigencia: string | null;
  diasRestantes: number | null;
  faixa: FaixaVencimento;
  valor: number;
  executadoOf: number;
  saldoRestanteOf: number;
  excedidoOf: number;
  percentualExecutado: number;
  responsavel: string | null;
}

export interface ExpiryTotals {
  contratos: number;
  valor: number;
  executadoOf: number;
  saldoRestanteOf: number;
  vencidos: number;
  vencemAte30: number;
  vencemAte90: number;
  semData: number;
}

/**
 * Lista completa de vencimentos do recorte (inclui vencidos ainda vigentes e
 * sem data, no fim). Ordenação padrão: fim da vigência, mais urgente primeiro.
 */
export function buildExpiryList(
  contracts: readonly OperationalContract[],
  movements: readonly OperationalMovement[],
  hoje: string,
  ordenacao: OrdenacaoVencimento = "vencimento",
): { rows: ExpiryRow[]; totals: ExpiryTotals } {
  const executado = executadoOfPorContrato(movements);
  const rows: ExpiryRow[] = contracts.map((c) => {
    const valor = cents(c.total_value);
    const exec = cents(executado.get(c.id) ?? 0);
    const saldo = valor - exec;
    const responsaveis = [c.manager_name, c.inspector_name]
      .map((nome) => nome?.trim())
      .filter((nome): nome is string => Boolean(nome));
    return {
      contractId: c.id,
      numero: c.number,
      instrumento: c.instrument_type,
      fornecedor: c.supplier_name,
      objeto: c.object,
      status: c.status,
      vigente: isVigente(c),
      fimVigencia: c.end_date,
      diasRestantes: diasRestantes(c.end_date, hoje),
      faixa: faixaVencimento(c.end_date, hoje),
      valor: money(valor),
      executadoOf: money(exec),
      saldoRestanteOf: money(saldo),
      excedidoOf: money(Math.max(0, -saldo)),
      percentualExecutado: valor > 0 ? Number(((exec / valor) * 100).toFixed(1)) : 0,
      responsavel: responsaveis.length ? [...new Set(responsaveis)].join(" · ") : null,
    };
  });

  const porVencimento = (a: ExpiryRow, b: ExpiryRow) => {
    if (a.fimVigencia === b.fimVigencia) return a.numero.localeCompare(b.numero, "pt-BR");
    if (!a.fimVigencia) return 1;
    if (!b.fimVigencia) return -1;
    return a.fimVigencia.localeCompare(b.fimVigencia);
  };
  rows.sort((a, b) => {
    if (ordenacao === "saldo") return b.saldoRestanteOf - a.saldoRestanteOf || porVencimento(a, b);
    if (ordenacao === "valor") return b.valor - a.valor || porVencimento(a, b);
    if (ordenacao === "fornecedor")
      return a.fornecedor.localeCompare(b.fornecedor, "pt-BR") || porVencimento(a, b);
    return porVencimento(a, b);
  });

  const valorTotal = rows.reduce((acc, r) => acc + cents(r.valor), 0);
  const execTotal = rows.reduce((acc, r) => acc + cents(r.executadoOf), 0);
  return {
    rows,
    totals: {
      contratos: rows.length,
      valor: money(valorTotal),
      executadoOf: money(execTotal),
      saldoRestanteOf: money(valorTotal - execTotal),
      vencidos: rows.filter((r) => r.faixa === "vencido").length,
      vencemAte30: rows.filter((r) => r.faixa === "ate30").length,
      vencemAte90: rows.filter(
        (r) => r.diasRestantes !== null && r.diasRestantes >= 0 && r.diasRestantes <= 90,
      ).length,
      semData: rows.filter((r) => r.faixa === "sem_data").length,
    },
  };
}

// ---------------------------------------------------------------------------
// Formatação e linhas de exportação/impressão (mesma lista da tela, completa)
// ---------------------------------------------------------------------------

const moedaFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatarMoedaRelatorio = (value: number) => moedaFmt.format(value);
export const formatarPercentualRelatorio = (value: number) =>
  `${value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

export function formatarDataRelatorio(iso: string | null): string {
  if (!iso) return "—";
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : iso;
}

export function rotuloDiasRestantes(dias: number | null): string {
  if (dias === null) return "Sem data";
  if (dias < 0) return `Vencido há ${Math.abs(dias)} dia(s)`;
  if (dias === 0) return "Vence hoje";
  return `${dias} dia(s) restantes`;
}

export const NOTA_SALDO_OF =
  "Saldo restante (OF) = valor vigente − executado líquido em Ordens de Fornecimento (consumo − estorno). Negativo indica executado acima do valor vigente.";
export const NOTA_SALDO_FINANCEIRO =
  "Saldo financeiro = valor vigente − empenhos ativos; só é exibido com a base de empenhos completa. Sem base completa, consta como base de empenhos incompleta, sem valor inventado.";

export interface SupplierExportRow {
  fornecedor: string;
  vigentes: string;
  valorVigente: string;
  executadoOf: string;
  saldoRestanteOf: string;
  percentualExecutado: string;
  percentualDisponivel: string;
  empenhadoAtivo: string;
  saldoFinanceiro: string;
  proximoVencimento: string;
  vencemAte90: string;
  vencidos: string;
}

export interface ExpiryExportRow {
  contrato: string;
  instrumento: string;
  fornecedor: string;
  objeto: string;
  fimVigencia: string;
  dias: string;
  faixa: string;
  valor: string;
  executadoOf: string;
  saldoRestanteOf: string;
  percentualExecutado: string;
  responsavel: string;
  situacao: string;
}

export function supplierExportRows(rows: readonly SupplierBalanceRow[]): SupplierExportRow[] {
  return rows.map((r) => ({
    fornecedor: r.fornecedor,
    vigentes: String(r.contratosVigentes),
    valorVigente: formatarMoedaRelatorio(r.valorVigente),
    executadoOf: formatarMoedaRelatorio(r.executadoOf),
    saldoRestanteOf: formatarMoedaRelatorio(r.saldoRestanteOf),
    percentualExecutado: formatarPercentualRelatorio(r.percentualExecutado),
    percentualDisponivel: formatarPercentualRelatorio(r.percentualDisponivel),
    empenhadoAtivo: r.empenhadoAtivo === null ? "—" : formatarMoedaRelatorio(r.empenhadoAtivo),
    saldoFinanceiro:
      r.saldoFinanceiro === null
        ? `Base de empenhos incompleta (${r.contratosComBase}/${r.contratosVigentes} contratos)`
        : formatarMoedaRelatorio(r.saldoFinanceiro),
    proximoVencimento: formatarDataRelatorio(r.proximoVencimento),
    vencemAte90: String(r.vencemAte90),
    vencidos: String(r.vencidos),
  }));
}

export function expiryExportRows(
  rows: readonly ExpiryRow[],
  instrumentoRotulos: Record<string, string>,
  statusRotulos: Record<string, string>,
): ExpiryExportRow[] {
  return rows.map((r) => ({
    contrato: r.numero,
    instrumento: r.instrumento ? (instrumentoRotulos[r.instrumento] ?? r.instrumento) : "Contrato",
    fornecedor: r.fornecedor,
    objeto: r.objeto || "Não especificado",
    fimVigencia: formatarDataRelatorio(r.fimVigencia),
    dias: rotuloDiasRestantes(r.diasRestantes),
    faixa: FAIXA_VENCIMENTO_ROTULOS[r.faixa],
    valor: formatarMoedaRelatorio(r.valor),
    executadoOf: formatarMoedaRelatorio(r.executadoOf),
    saldoRestanteOf: formatarMoedaRelatorio(r.saldoRestanteOf),
    percentualExecutado: formatarPercentualRelatorio(r.percentualExecutado),
    responsavel: r.responsavel ?? "—",
    situacao: statusRotulos[r.status] ?? r.status,
  }));
}

/** Descrição legível dos filtros aplicados, para cabeçalho de impressão. */
export function descreverFiltrosOperacionais(
  filters: OperationalFilters,
  rotulos: {
    fornecedorNome?: string | null;
    instrumentoRotulos: Record<string, string>;
    statusRotulos: Record<string, string>;
    ordenacaoRotulo: string;
    mostrandoTeste: boolean;
  },
): string[] {
  const periodo =
    filters.periodo === "ano_atual"
      ? `Exercício atual (${filters.hoje.slice(0, 4)})`
      : filters.periodo === "12m"
        ? "Últimos 12 meses"
        : "Todo o histórico";
  const situacao =
    filters.status === "todos"
      ? "Todas as situações"
      : filters.status === "vigentes"
        ? "Somente vigentes"
        : (rotulos.statusRotulos[filters.status] ?? filters.status);
  const instrumento =
    filters.instrumento === "todos"
      ? "Todos os instrumentos"
      : (rotulos.instrumentoRotulos[filters.instrumento] ?? filters.instrumento);
  const faixa =
    filters.faixaVencimento === "todos"
      ? "Todas as faixas de vencimento"
      : FAIXA_VENCIMENTO_ROTULOS[filters.faixaVencimento];
  const linhas = [
    `Período: ${periodo}`,
    `Situação: ${situacao}`,
    `Instrumento: ${instrumento}`,
    `Fornecedor: ${filters.fornecedor === "todos" ? "Todos" : (rotulos.fornecedorNome ?? "Selecionado")}`,
    `Vencimento: ${faixa}`,
    `Ordenação: ${rotulos.ordenacaoRotulo}`,
    rotulos.mostrandoTeste
      ? "Dados de teste: incluídos (alternância ligada)"
      : "Dados de teste: ocultos",
  ];
  if (filters.busca.trim()) linhas.unshift(`Busca: “${filters.busca.trim()}”`);
  return linhas;
}

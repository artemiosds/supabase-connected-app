import { formatarMoeda } from "./contratacao";
import {
  calcularQuantidadeConsumida,
  calcularSaldoDisponivel,
  classificarNivelSaldo,
} from "./contract-item-balance";

export interface BIContract {
  id: string;
  number: string;
  supplier_id: string | null;
  supplier_name: string;
  process_id: string | null;
  instrument_type: string | null;
  total_value: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
}

export interface BIItem {
  id: string;
  contract_id: string;
  description: string;
  unit: string;
  quantity_total: number;
  created_at: string;
}

export interface BIMovement {
  contract_item_id: string;
  movement_type: string;
  quantity: number;
  created_at: string;
}

export interface BIProcess {
  id: string;
  status: string;
  estimated_value: number | null;
}

export interface BIDocument {
  supplier_id: string;
  expires_at: string | null;
  status: string;
}

export interface BIInspection {
  contract_id: string;
  status: string;
}

const DAY = 86_400_000;
const isActive = (c: BIContract) => c.status === "active" || c.status === "vigente";
const day = (date: string) => Date.parse(date.slice(0, 10) + "T00:00:00Z");
const money = (value: number) => Math.round(value * 100) / 100;

export function calculateStrategicBI(input: {
  allContracts: BIContract[];
  selected: BIContract[];
  items: BIItem[];
  movements: BIMovement[];
  processes: BIProcess[] | null;
  documents: BIDocument[] | null;
  inspections: BIInspection[] | null;
  today: string;
}) {
  const today = day(input.today);
  const selectedIds = new Set(input.selected.map((c) => c.id));
  const active = new Map(input.selected.filter(isActive).map((c) => [c.id, c]));
  const grouped = new Map<string, BIContract[]>();
  for (const c of input.allContracts) {
    if (!c.process_id) continue;
    const list = grouped.get(c.process_id) ?? [];
    list.push(c);
    grouped.set(c.process_id, list);
  }
  const comparisons = (input.processes ?? []).flatMap((p) => {
    const contracts = grouped.get(p.id) ?? [];
    const estimated = Number(p.estimated_value);
    if (
      p.status !== "concluido" ||
      !(estimated > 0) ||
      contracts.length === 0 ||
      contracts.some(
        (c) =>
          !selectedIds.has(c.id) ||
          c.instrument_type !== "contrato" ||
          (!isActive(c) && c.status !== "encerrado") ||
          !(c.total_value > 0),
      )
    )
      return [];
    const contracted = money(contracts.reduce((sum, c) => sum + c.total_value, 0));
    return [
      {
        id: p.id,
        contracts: contracts.map((c) => c.number).join(", "),
        estimated,
        contracted,
        difference: money(estimated - contracted),
      },
    ];
  });

  const byItem = new Map<string, BIMovement[]>();
  for (const m of input.movements) {
    if (day(m.created_at) > today) continue;
    const list = byItem.get(m.contract_item_id) ?? [];
    list.push(m);
    byItem.set(m.contract_item_id, list);
  }
  const forecast = input.items
    .flatMap((item) => {
      const contract = active.get(item.contract_id);
      if (!contract || !(item.quantity_total > 0)) return [];
      const movements = byItem.get(item.id) ?? [];
      const balance = calcularSaldoDisponivel(item.quantity_total, movements);
      const level = classificarNivelSaldo((balance / item.quantity_total) * 100);
      const start = Math.max(
        today - 89 * DAY,
        day(item.created_at),
        contract.start_date ? day(contract.start_date) : -Infinity,
      );
      const coverage = Math.floor((today - start) / DAY) + 1;
      const recent = movements.filter((m) => day(m.created_at) >= start);
      const consumingDays = new Set(
        recent
          .filter((m) => m.movement_type === "consumption" && m.quantity > 0)
          .map((m) => m.created_at.slice(0, 10)),
      ).size;
      const net = calcularQuantidadeConsumida(recent);
      const days =
        balance === 0
          ? 0
          : coverage >= 30 && consumingDays >= 2 && net > 0
            ? Math.floor(balance / (net / coverage))
            : null;
      return [
        {
          id: item.id,
          contract: contract.number,
          description: item.description,
          unit: item.unit,
          balance,
          level,
          days,
        },
      ];
    })
    .sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity) || a.balance - b.balance);

  const expiredDocs = new Map<string, number>();
  for (const d of input.documents ?? []) {
    if (d.expires_at && day(d.expires_at) < today && d.status === "active") {
      expiredDocs.set(d.supplier_id, (expiredDocs.get(d.supplier_id) ?? 0) + 1);
    }
  }
  const inspections = new Map<string, number>();
  for (const r of input.inspections ?? []) {
    if (["registrada", "aguardando_defesa", "encaminhada_sancao"].includes(r.status)) {
      inspections.set(r.contract_id, (inspections.get(r.contract_id) ?? 0) + 1);
    }
  }
  const suppliers = new Map<
    string,
    {
      id: string;
      name: string;
      contracts: number;
      value: number;
      expired: number | null;
      occurrences: number | null;
    }
  >();
  let renewals = 0;
  let overdue = 0;
  for (const c of active.values()) {
    const remaining = c.end_date ? (day(c.end_date) - today) / DAY : Infinity;
    if (remaining < 0) overdue++;
    else if (remaining <= 90) renewals++;
    if (!c.supplier_id) continue;
    const row = suppliers.get(c.supplier_id) ?? {
      id: c.supplier_id,
      name: c.supplier_name,
      contracts: 0,
      value: 0,
      expired: input.documents === null ? null : (expiredDocs.get(c.supplier_id) ?? 0),
      occurrences: input.inspections === null ? null : 0,
    };
    row.contracts++;
    row.value = money(row.value + c.total_value);
    if (row.occurrences !== null) row.occurrences += inspections.get(c.id) ?? 0;
    suppliers.set(row.id, row);
  }
  return {
    comparisons,
    comparisonAvailable: input.processes !== null,
    difference: money(comparisons.reduce((sum, r) => sum + r.difference, 0)),
    forecast,
    critical: forecast.filter((r) => r.level === "esgotado" || r.level === "critico").length,
    projected: forecast.filter((r) => r.days !== null && r.days <= 30).length,
    renewals,
    overdue,
    suppliers: [...suppliers.values()].sort((a, b) => b.value - a.value),
    documentsAvailable: input.documents !== null,
    inspectionsAvailable: input.inspections !== null,
  };
}

export type StrategicBI = ReturnType<typeof calculateStrategicBI>;

export function strategicSummary(bi: StrategicBI): string[] {
  return [
    `Comparação indicativa estimado x contratado: ${!bi.comparisonAvailable ? "Consulta indisponível" : bi.comparisons.length ? `${formatarMoeda(bi.difference)} (${bi.comparisons.length} processos)` : "Sem base comparável"}.`,
    "Diferença não representa economia homologada; verificar escopo e aditivos.",
    `Vigências: ${bi.renewals} até 90 dias; ${bi.overdue} com data final vencida e status vigente.`,
    `Saldo contratual: ${bi.critical} itens críticos/esgotados; ${bi.projected} esgotados ou com projeção até 30 dias.`,
    `Fornecedores com vínculo vigente: ${bi.suppliers.length}. Documentação: ${bi.documentsAvailable ? "consultada" : "indisponível"}. Fiscalização: ${bi.inspectionsAvailable ? "consultada" : "indisponível"}.`,
    "Projeção linear: consumo líquido dos últimos 90 dias, mínimo de 30 dias de cobertura e consumo em dois dias distintos. Não representa estoque físico.",
  ];
}

// Medição isolada de volume (A5): massa simulada em memória, sem banco.
// Uso: bun run scripts/volume-bench.ts
import {
  buildSupplierBalances,
  buildExpiryList,
  filterOperationalContracts,
  executadoOfPorContrato,
} from "../src/lib/operational-report.ts";
import {
  resumirProcessoWorkflow,
  resumirProcessoWorkflowAgregado,
  filtrarProcessosBase,
  ordenarProcessos,
  resumirWorkflow,
} from "../src/lib/process-workflow-board.ts";
import { painelDaEquipe, alertasDosProcessos } from "../src/lib/process-team.ts";

function bench(name: string, fn: () => unknown, reps = 5) {
  fn();
  const times: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(
    `${name}: mediana ${times[Math.floor(times.length / 2)].toFixed(1)}ms min ${times[0].toFixed(1)} max ${times[times.length - 1].toFixed(1)}`,
  );
}

for (const N of [500, 2000, 5000]) {
  const contracts = Array.from({ length: N }, (_, i) => ({
    id: `c${i}`,
    number: `${i}/2026`,
    object: `Objeto contrato numero ${i} medicamentos`,
    instrument_type: i % 3 ? "contrato" : "ata_registro_precos",
    total_value: 10000 + i * 137,
    status: "vigente",
    start_date: "2026-01-01",
    end_date: `2027-${String((i % 12) + 1).padStart(2, "0")}-15`,
    supplier_id: `s${i % 200}`,
    supplier_name: `Fornecedor ${i % 200}`,
    manager_name: `Gestor ${i % 30}`,
    inspector_name: `Fiscal ${i % 30}`,
  }));
  const movements = Array.from({ length: N * 10 }, (_, i) => ({
    contract_id: `c${i % N}`,
    quantity: 2,
    unit_price: 50,
    total_value: 100,
    movement_type: i % 17 ? "consumo" : "estorno",
  }));
  const commitments = Array.from({ length: N * 2 }, (_, i) => ({
    contract_id: `c${i % N}`,
    amount: 1000,
    status: "ativo",
  }));
  console.log(
    `\n== ${N} contratos, ${movements.length} movimentos OF, ${commitments.length} empenhos ==`,
  );
  bench("filtro relatorio", () =>
    filterOperationalContracts(contracts, {
      busca: "medicamentos",
      periodo: "todos",
      status: "todos",
      instrumento: "todos",
      fornecedor: "todos",
      faixaVencimento: "todos",
      hoje: "2026-12-31",
    }),
  );
  bench("executado OF", () => executadoOfPorContrato(movements));
  const exec = executadoOfPorContrato(movements);
  bench("saldo por fornecedor", () =>
    buildSupplierBalances(contracts, exec, commitments, "2026-12-31", "saldo"),
  );
  bench("lista vencimentos", () =>
    buildExpiryList(contracts, exec, commitments, "2026-12-31", "vencimento"),
  );
  bench("payload JSON contratos KB", () => JSON.stringify(contracts).length);
  console.log(
    `payload contratos: ${(JSON.stringify(contracts).length / 1024).toFixed(0)} KB; movimentos ${(JSON.stringify(movements).length / 1024).toFixed(0)} KB`,
  );
}

for (const N of [500, 2000]) {
  const stages = [
    "planejamento",
    "estudos",
    "objeto",
    "pesquisa",
    "parecer",
    "autorizacao",
    "publicacao",
    "julgamento",
    "assinatura",
    "fiscalizacao",
  ];
  const sources = Array.from({ length: N }, (_, i) => ({
    id: `p${i}`,
    number: `PE-${i}/2026`,
    title: `Processo ${i}`,
    modality: "pregao",
    stage: stages[i % 10] as never,
    status: "em_andamento",
    priority: "normal",
    requesting_unit: "Planejamento",
    responsible_name: `Resp ${i % 25}`,
    responsible_user_id: `u${i % 25}`,
    estimated_value: 50000 + i,
    due_date: "2027-01-15",
    updated_at: "2026-12-20T12:00:00Z",
    process_items: stages.flatMap((stage, j) =>
      [0, 1, 2].map((k) => ({
        stage,
        title: `Item ${j}-${k}`,
        is_done: j < i % 10,
        sort_order: k,
        responsible_name: `Resp ${i % 25}`,
        responsible_user_id: `u${i % 25}`,
        due_date: "2027-01-10",
        updated_at: "2026-12-20T12:00:00Z",
      })),
    ),
  }));
  console.log(`\n== ${N} processos x30 itens checklist ==`);
  bench("resumir workflow (todos)", () =>
    sources.map((s) => resumirProcessoWorkflow(s, new Date("2026-12-31T12:00:00"))),
  );
  const rows = sources.map((s) => resumirProcessoWorkflow(s, new Date("2026-12-31T12:00:00")));
  bench("filtrar+ordenar+resumo", () => {
    const f = filtrarProcessosBase(rows, {
      busca: "processo",
      status: "todos",
      etapa: "todas",
      modalidade: "todas",
      profissional: "todos",
    } as never);
    ordenarProcessos(f, "prazo" as never);
    resumirWorkflow(f);
  });
  bench("painel equipe+alertas", () => {
    painelDaEquipe(rows, [], new Date("2026-12-31T12:00:00"));
    alertasDosProcessos(rows, [], new Date("2026-12-31T12:00:00"));
  });
  console.log(
    `payload processos+checklist: ${(JSON.stringify(sources).length / 1024 / 1024).toFixed(2)} MB`,
  );
  const agregadas = sources.map((src) => ({
    ...src,
    process_items: undefined,
    itens_etapa_atual: src.process_items.filter((i) => i.stage === src.stage),
    etapas_presentes: [...new Set(src.process_items.map((i) => i.stage))],
    ultima_atividade: src.updated_at,
  }));
  bench("resumir agregado RPC (todos)", () =>
    agregadas.map((a) =>
      resumirProcessoWorkflowAgregado(a as never, new Date("2026-12-31T12:00:00")),
    ),
  );
  console.log(
    `payload agregado RPC: ${(JSON.stringify(agregadas).length / 1024 / 1024).toFixed(2)} MB`,
  );
}

import { describe, expect, it } from "vitest";
import {
  criticidadeTarefa,
  destinoMinhaTarefa,
  type FluxoMinhaTarefa,
  type FiscalizacaoMinhaTarefa,
  filtrarTarefas,
  type MinhaTarefa,
  montarMinhasTarefas,
  type ProcessoMinhaTarefa,
  type EtapaMinhaTarefa,
  type ContratoMinhaTarefa,
  type DocumentoMinhaTarefa,
} from "./my-tasks";

const hoje = new Date(2026, 10, 18);
const processo = (overrides: Partial<ProcessoMinhaTarefa> = {}): ProcessoMinhaTarefa => ({
  id: "p1",
  number: "17/2026",
  title: "Aquisição de medicamentos",
  stage: "planejamento",
  status: "em_andamento",
  responsible_user_id: null,
  responsible_name: null,
  due_date: null,
  ...overrides,
});
const etapa = (overrides: Partial<EtapaMinhaTarefa> = {}): EtapaMinhaTarefa => ({
  process_id: "p1",
  stage: "planejamento",
  title: "Preparar DFD",
  is_done: false,
  responsible_user_id: "user-1",
  responsible_name: "Equipe",
  ...overrides,
});
const contrato = (overrides: Partial<ContratoMinhaTarefa> = {}): ContratoMinhaTarefa => ({
  id: "c1",
  number: "28/2026",
  supplier_id: "s1",
  end_date: "2026-12-01",
  status: "vigente",
  manager_user_id: "user-1",
  inspector_user_id: null,
  ...overrides,
});
const certidao = (overrides: Partial<DocumentoMinhaTarefa> = {}): DocumentoMinhaTarefa => ({
  id: "d1",
  supplier_id: "s1",
  title: "Certidão Federal",
  document_type: "certidao_federal",
  expires_at: "2026-11-17",
  status: "active",
  ...overrides,
});

describe("minhas tarefas municipais", () => {
  it("mostra atribuição direta e etapa atual não concluída", () => {
    const tasks = montarMinhasTarefas("user-1", null, [processo()], [etapa()], [], [], hoje);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ tipo: "processo", titulo: "Processo nº 17/2026" });
    expect(tasks[0]?.descricao).toContain("Preparar DFD");
  });

  it("rotula ata de registro de preços como Ata, nunca como Contrato", () => {
    const tasks = montarMinhasTarefas(
      "user-1",
      null,
      [],
      [],
      [contrato({ number: "ATA-001/2026", instrument_type: "ata_registro_precos" })],
      [],
      hoje,
    );
    expect(tasks[0]?.titulo).toBe("Ata nº ATA-001/2026");
    expect(tasks[0]?.descricao).toContain("ata");
  });

  it("não confunde atribuições de outras pessoas ou de etapas anteriores", () => {
    const tasks = montarMinhasTarefas(
      "user-1",
      "João Souza",
      [processo({ id: "p1", responsible_name: "Maria Silva" })],
      [etapa({ responsible_user_id: "user-2" }), etapa({ stage: "estudos" })],
      [],
      [],
      hoje,
    );
    expect(tasks).toEqual([]);
  });

  it("usa o nome confirmado apenas quando não existe vínculo por UUID", () => {
    const tasks = montarMinhasTarefas(
      "user-1",
      "Ana Silva",
      [
        processo({ responsible_name: "ana silva" }),
        processo({
          id: "p2",
          number: "18/2026",
          responsible_name: "Ana Silva",
          responsible_user_id: "user-2",
        }),
      ],
      [],
      [],
      [],
      hoje,
    );
    expect(tasks.map((task) => task.entityId)).toEqual(["p1"]);
  });

  it("filtra contratos de até 180 dias e certidões apenas de fornecedores fiscalizados", () => {
    const tasks = montarMinhasTarefas(
      "user-1",
      null,
      [],
      [],
      [
        contrato(),
        contrato({ id: "c2", end_date: "2027-08-01" }),
        contrato({ id: "c3", supplier_id: "s2", manager_user_id: "user-2" }),
      ],
      [
        certidao(),
        certidao({ id: "d2", supplier_id: "s2" }),
        certidao({ id: "d3", document_type: "contrato" }),
      ],
      hoje,
    );
    expect(tasks.map((task) => task.id)).toEqual(["certidao-d1", "contrato-c1"]);
  });

  it("inclui planejamento antecipado e contratos vencidos ainda vigentes", () => {
    const tasks = montarMinhasTarefas(
      "user-1",
      null,
      [],
      [],
      [
        contrato({ id: "overdue", end_date: "2026-11-17" }),
        contrato({ id: "planning", end_date: "2027-03-01" }),
        contrato({ id: "closed", status: "encerrado", end_date: "2026-11-17" }),
      ],
      [],
      hoje,
    );
    expect(tasks.map((task) => task.entityId)).toEqual(["overdue", "planning"]);
  });

  it("define as faixas de criticidade solicitadas", () => {
    expect(criticidadeTarefa(-1)).toBe("critical");
    expect(criticidadeTarefa(29)).toBe("critical");
    expect(criticidadeTarefa(30)).toBe("attention");
    expect(criticidadeTarefa(60)).toBe("attention");
    expect(criticidadeTarefa(61)).toBe("info");
    expect(criticidadeTarefa(180)).toBe("info");
    expect(criticidadeTarefa(181)).toBe("normal");
    expect(criticidadeTarefa(null)).toBe("normal");
  });

  it("não apresenta tarefas sem sessão de usuário", () => {
    expect(
      montarMinhasTarefas(
        "",
        "Ana Silva",
        [processo()],
        [etapa()],
        [contrato()],
        [certidao()],
        hoje,
      ),
    ).toEqual([]);
  });
  it("integra providências atribuídas do checklist de renovação à Central de Tarefas", () => {
    const tasks = montarMinhasTarefas("user-1", null, [], [], [], [], hoje, [
      {
        id: "renewal-task-1",
        contract_id: "c1",
        title: "Emitir relatório de execução",
        due_date: "2026-11-20",
        status: "pending",
        item_key: "relatorio_execucao",
      },
    ]);

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      id: "renovacao-renewal-task-1",
      tipo: "renovacao",
      destino: "/contratos",
      entityId: "c1",
      dias: 2,
    });
  });
});

describe("radar de desabastecimento em minhas tarefas", () => {
  const item = (
    quantity: number,
    movements: Array<{ movement_type: string; quantity: number }>,
  ) => ({
    contract_id: "c1",
    contract_number: "28/2026",
    item_id: "i1",
    description: "Dipirona 500mg",
    quantity_total: quantity,
    movements,
  });
  const tasks = (items: ReturnType<typeof item>[], contracts = [contrato()]) =>
    montarMinhasTarefas("user-1", null, [], [], contracts, [], hoje, [], items);

  it("gera uma tarefa crítica por contrato para item esgotado ou até 20%", () => {
    const result = tasks([
      item(10, [{ movement_type: "consumption", quantity: 10 }]),
      {
        ...item(10, [{ movement_type: "consumption", quantity: 8 }]),
        item_id: "i2",
        description: "Amoxicilina",
      },
    ]).filter((task) => task.tipo === "saldo_critico");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "saldo-critico-c1",
      dias: 0,
      destino: "/contratos",
      entityId: "c1",
    });
    expect(result[0]?.descricao).toContain("Dipirona 500mg, Amoxicilina");
    expect(criticidadeTarefa(result[0]?.dias ?? null)).toBe("critical");
  });

  it("acima de 20% gera atenção preventiva sem criar alerta crítico", () => {
    expect(
      tasks([item(10, [{ movement_type: "consumption", quantity: 7.9 }])]).filter(
        (task) => task.tipo === "saldo_critico",
      ),
    ).toHaveLength(0);
  });

  it("emite apenas um alerta preventivo por contrato e elimina ao normalizar", () => {
    const emAtencao = item(10, [{ movement_type: "consumption", quantity: 5 }]);
    const resultado = tasks([emAtencao, { ...emAtencao, item_id: "i2" }]);
    const preventivos = resultado.filter((task) => task.tipo === "saldo_atencao");
    expect(preventivos).toHaveLength(1);
    expect(preventivos[0]).toMatchObject({ dias: null, entityId: "c1" });
    expect(destinoMinhaTarefa(preventivos[0] as MinhaTarefa)).toBe(
      "/contratos?contrato=c1&saldo=1&voltar=pendencias",
    );
    expect(tasks([item(10, [])]).some((task) => task.tipo === "saldo_atencao")).toBe(false);
    const critico = item(10, [{ movement_type: "consumption", quantity: 9 }]);
    expect(
      tasks([emAtencao, { ...critico, item_id: "i3" }]).some(
        (task) => task.tipo === "saldo_atencao",
      ),
    ).toBe(false);
  });

  it("ignora contratos sem vínculo e instrumentos encerrados", () => {
    expect(
      tasks(
        [item(10, [{ movement_type: "consumption", quantity: 10 }])],
        [
          contrato({ manager_user_id: "outro", inspector_user_id: "outro" }),
          contrato({ id: "encerrado", status: "encerrado" }),
        ],
      ).filter((task) => task.tipo === "saldo_critico"),
    ).toHaveLength(0);
  });

  it("considera estornos ao calcular o saldo disponível", () => {
    const movements = [
      { movement_type: "consumption", quantity: 9 },
      { movement_type: "reversal", quantity: 2 },
    ];
    expect(
      tasks([item(10, movements)]).filter((task) => task.tipo === "saldo_critico"),
    ).toHaveLength(0);
    expect(
      tasks([item(10, movements.slice(0, 1))]).filter((task) => task.tipo === "saldo_critico"),
    ).toHaveLength(1);
  });
});

describe("filtros da central de tarefas", () => {
  const tarefas: MinhaTarefa[] = [-1, 0, 1, 7, 8, null].map((dias) => ({
    id: String(dias),
    entityId: "p1",
    tipo: "processo",
    destino: "/processos",
    titulo: "Aquisição de insumos",
    descricao: "Farmácia central",
    dias,
  }));
  const saldo: MinhaTarefa = {
    tipo: "saldo_critico",
    id: "saldo",
    entityId: "c1",
    titulo: "Estoque",
    descricao: "Saldo crítico",
    destino: "/contratos",
    dias: 0,
  };
  const lista = [...tarefas, saldo];

  it("combina categoria, termos sem acentos e próximos sete dias", () => {
    const itens = filtrarTarefas(lista, "processo", " FARMACIA  aquisicao ", "semana");
    expect(itens.map((t) => t.dias)).toEqual([1, 7]);
    expect(filtrarTarefas(lista, "contrato", "", "todos")).toEqual([]);
    expect(filtrarTarefas(lista, "todas", "insumos hospital", "todos")).toEqual([]);
  });

  it("distingue estoque urgente de vencimentos e conserva a ordem", () => {
    expect(filtrarTarefas(lista, "todas", "", "vencidas")).toEqual([tarefas[0]]);
    expect(filtrarTarefas(lista, "urgentes", "", "hoje")).toEqual([tarefas[1]]);
    expect(filtrarTarefas(lista, "todas", "", "sem_prazo")).toEqual([tarefas[5], saldo]);
    expect(filtrarTarefas(lista, "urgentes", "", "todos")).toContain(saldo);
  });
});

describe("automação de prazos operacionais", () => {
  const fluxo: FluxoMinhaTarefa = {
    id: "f1",
    title: "Conferir etapa",
    template_name: "Compras",
    status: "em_andamento",
    assigned_to: "user-1",
    due_date: "2026-11-19",
  };
  const fiscalizacao: FiscalizacaoMinhaTarefa = {
    id: "fisc1",
    contract_id: "c1",
    title: "Conferir defesa",
    record_number: "01/2026",
    status: "aguardando_defesa",
    defense_deadline: "2026-11-17",
  };

  it("inclui apenas fluxos em andamento atribuídos ao usuário", () => {
    const resultado = montarMinhasTarefas(
      "user-1",
      null,
      [],
      [],
      [],
      [],
      hoje,
      [],
      [],
      [
        fluxo,
        { ...fluxo, id: "f2", assigned_to: "outro" },
        { ...fluxo, id: "f3", status: "concluido" },
      ],
    );
    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({ tipo: "fluxo", dias: 1 });
    expect(destinoMinhaTarefa(resultado[0] as MinhaTarefa)).toBe(
      "/fluxos?fluxo=f1&voltar=pendencias",
    );
  });

  it("destaca defesas vencidas apenas de contratos sob responsabilidade", () => {
    const resultado = montarMinhasTarefas(
      "user-1",
      null,
      [],
      [],
      [contrato()],
      [],
      hoje,
      [],
      [],
      [],
      [
        fiscalizacao,
        { ...fiscalizacao, id: "fisc2", contract_id: "outro" },
        { ...fiscalizacao, id: "fisc3", status: "regularizada" },
        { ...fiscalizacao, id: "fisc4", defense_deadline: null },
      ],
    ).filter((task) => task.tipo === "fiscalizacao");
    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({ dias: -1, entityId: "c1" });
    expect(destinoMinhaTarefa(resultado[0] as MinhaTarefa)).toBe(
      "/contratos?contrato=c1&aba=fiscalizacao&voltar=pendencias",
    );
  });

  it("ofício aguardando resposta entra na fila e abre direto no ofício", () => {
    const resultado = montarMinhasTarefas(
      "user-1",
      null,
      [],
      [],
      [],
      [],
      hoje,
      [],
      [],
      [],
      [],
      [
        {
          id: "o1",
          number: 7,
          year: 2026,
          recipient: "Secretaria de Obras",
          subject: "Resposta ao pedido",
          status: "awaiting_response",
          response_due_date: "2026-11-20",
          sector_name: "Planejamento",
        },
        {
          id: "o2",
          number: 8,
          year: 2026,
          recipient: "X",
          subject: "Y",
          status: "responded",
          response_due_date: null,
          sector_name: "Planejamento",
        },
      ],
    );
    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({ tipo: "oficio", dias: 2 });
    expect(destinoMinhaTarefa(resultado[0] as MinhaTarefa)).toBe(
      "/oficios?oficio=o1&voltar=pendencias",
    );
  });

  it("certidão abre na ficha do fornecedor, não em documento genérico", () => {
    const resultado = montarMinhasTarefas("user-1", null, [], [], [contrato()], [certidao()], hoje);
    const tarefa = resultado.find((task) => task.tipo === "certidao");
    expect(tarefa).toBeDefined();
    expect(destinoMinhaTarefa(tarefa as MinhaTarefa)).toBe(
      "/fornecedores?fornecedor=s1&ficha=1&voltar=pendencias",
    );
  });
});

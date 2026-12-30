import { describe, expect, it } from "vitest";
import { resumirProcessoWorkflow, type ProcessBoardSource } from "./process-workflow-board";
import { alertasDosProcessos, painelDaEquipe, type EventoEquipeProcesso } from "./process-team";

const AGORA = new Date(2026, 11, 30, 12, 0, 0);

function fonte(parcial: Partial<ProcessBoardSource> = {}): ProcessBoardSource {
  return {
    id: "p1",
    number: "PE-001/2026",
    title: "Aquisição de medicamentos",
    modality: "pregao",
    stage: "pesquisa",
    status: "em_andamento",
    priority: "normal",
    requesting_unit: "Farmácia",
    responsible_name: "Maria",
    responsible_user_id: "maria",
    estimated_value: 1000,
    due_date: "2026-12-20",
    updated_at: "2026-12-29T12:00:00.000Z",
    process_items: [
      {
        stage: "pesquisa",
        title: "Cotações de preços (mín. 3)",
        is_done: false,
        sort_order: 0,
        responsible_name: "Maria",
        responsible_user_id: "maria",
        due_date: "2026-12-20",
        updated_at: "2026-12-29T12:00:00.000Z",
      },
    ],
    ...parcial,
  };
}

describe("painelDaEquipe", () => {
  it("agrupa por profissional, conta sem responsável e não inventa tempo médio", () => {
    const rows = [
      resumirProcessoWorkflow(fonte(), AGORA),
      resumirProcessoWorkflow(
        fonte({
          id: "p2",
          number: "PE-002/2026",
          responsible_name: null,
          responsible_user_id: null,
          process_items: [
            {
              stage: "pesquisa",
              title: "Cotações",
              is_done: false,
              sort_order: 0,
              responsible_name: null,
              responsible_user_id: null,
              due_date: "2027-01-10",
              updated_at: "2026-12-29T12:00:00.000Z",
            },
          ],
        }),
        AGORA,
      ),
    ];
    const painel = painelDaEquipe(rows, [], AGORA);
    expect(painel.porProfissional).toHaveLength(1);
    expect(painel.porProfissional[0]).toMatchObject({ nome: "Maria", total: 1, atrasados: 1 });
    expect(painel.semResponsavel).toBe(1);
    expect(painel.historicoSuficiente).toBe(false);
    expect(painel.tempoMedioPorEtapa.every((tempo) => tempo.diasMedios === null)).toBe(true);
  });

  it("tempo médio só com passagem completa registrada", () => {
    const rows = [resumirProcessoWorkflow(fonte(), AGORA)];
    const eventos: EventoEquipeProcesso[] = [
      {
        id: "e1",
        processId: "p1",
        action: "process.stage_advanced",
        created_at: "2026-12-01T12:00:00.000Z",
        de: "objeto",
        para: "pesquisa",
        responsavelSeguinteId: "maria",
        devolucao: false,
      },
      {
        id: "e2",
        processId: "p1",
        action: "process.stage_advanced",
        created_at: "2026-12-11T12:00:00.000Z",
        de: "pesquisa",
        para: "parecer",
        responsavelSeguinteId: "joao",
        devolucao: false,
      },
    ];
    const painel = painelDaEquipe(rows, eventos, AGORA);
    const pesquisa = painel.tempoMedioPorEtapa.find((tempo) => tempo.id === "pesquisa");
    expect(painel.historicoSuficiente).toBe(true);
    expect(pesquisa).toMatchObject({ amostras: 1, diasMedios: 10 });
  });
});

describe("alertasDosProcessos", () => {
  it("prazo atrasado há 7+ dias escala ao gestor, sem duplicar chave", () => {
    const rows = [resumirProcessoWorkflow(fonte(), AGORA)];
    const alertas = alertasDosProcessos(rows, [], AGORA);
    const prazo = alertas.filter((alerta) => alerta.tipo === "atrasado");
    expect(prazo).toHaveLength(1);
    expect(prazo[0]?.escalarGestor).toBe(true);
    expect(new Set(alertas.map((alerta) => alerta.chave)).size).toBe(alertas.length);
  });

  it("etapa recebida nas últimas 72h alerta uma vez por evento", () => {
    const rows = [
      resumirProcessoWorkflow(
        fonte({
          due_date: "2027-02-01",
          process_items: [
            {
              stage: "pesquisa",
              title: "Cotações",
              is_done: false,
              sort_order: 0,
              responsible_name: "Maria",
              responsible_user_id: "maria",
              due_date: "2027-02-01",
              updated_at: "2026-12-30T10:00:00.000Z",
            },
          ],
        }),
        AGORA,
      ),
    ];
    const evento: EventoEquipeProcesso = {
      id: "e9",
      processId: "p1",
      action: "process.stage_advanced",
      created_at: "2026-12-30T10:00:00.000Z",
      de: "objeto",
      para: "pesquisa",
      responsavelSeguinteId: "maria",
      devolucao: false,
    };
    const alertas = alertasDosProcessos(rows, [evento, evento], AGORA);
    expect(alertas.filter((alerta) => alerta.tipo === "recebida")).toHaveLength(1);
  });
});

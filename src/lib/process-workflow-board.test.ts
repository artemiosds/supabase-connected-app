import { describe, expect, it } from "vitest";
import {
  correspondeFiltroRapido,
  filtrarProcessosBase,
  ordenarProcessos,
  profissionaisDosProcessos,
  resumirProcessoWorkflow,
  resumirProcessoWorkflowAgregado,
  resumirWorkflow,
  type ProcessBoardSource,
} from "./process-workflow-board";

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
    responsible_name: "Responsável geral",
    responsible_user_id: "geral",
    estimated_value: 1000,
    due_date: "2027-01-20",
    updated_at: "2026-12-29T12:00:00.000Z",
    process_items: [
      {
        stage: "pesquisa",
        title: "Cotações de preços (mín. 3)",
        is_done: false,
        sort_order: 0,
        responsible_name: "Maria",
        responsible_user_id: "maria",
        due_date: "2026-12-29",
        updated_at: "2026-12-20T12:00:00.000Z",
      },
      {
        stage: "pesquisa",
        title: "Mapa comparativo de preços",
        is_done: false,
        sort_order: 1,
        responsible_name: null,
        responsible_user_id: null,
        due_date: null,
        updated_at: "2026-12-29T12:00:00.000Z",
      },
    ],
    ...parcial,
  };
}

describe("resumirProcessoWorkflow", () => {
  it("deriva etapa, responsável/prazo da pendência e dias parado da última atividade", () => {
    const row = resumirProcessoWorkflow(fonte(), AGORA);
    expect(row.etapaNumero).toBe(4);
    expect(row.faltamEtapas).toBe(6);
    expect(row.pendenciaPrincipal).toBe("Cotações de preços (mín. 3)");
    expect(row.responsavelAtualNome).toBe("Maria");
    expect(row.prazoAtual).toBe("2026-12-29");
    expect(row.prazoFonte).toBe("etapa");
    expect(row.atrasado).toBe(true);
    expect(row.diasParado).toBe(1);
    expect(row.parado).toBe(false);
  });

  it("marca parado acima de 8 dias e sem responsável só sem dono da etapa e do processo", () => {
    const row = resumirProcessoWorkflow(
      fonte({
        responsible_name: null,
        responsible_user_id: null,
        updated_at: "2026-12-10T12:00:00.000Z",
        process_items: [
          {
            stage: "pesquisa",
            title: "Cotações",
            is_done: false,
            sort_order: 0,
            responsible_name: null,
            responsible_user_id: null,
            due_date: "2027-01-05",
            updated_at: "2026-12-10T12:00:00.000Z",
          },
        ],
      }),
      AGORA,
    );
    expect(row.diasParado).toBe(20);
    expect(row.parado).toBe(true);
    expect(row.semResponsavel).toBe(true);
    expect(row.venceEstaSemana).toBe(true);
  });

  it("sem pendência na etapa aponta avanço; concluído não atrasa nem para", () => {
    const pronto = resumirProcessoWorkflow(
      fonte({
        process_items: [
          {
            stage: "pesquisa",
            title: "Cotações",
            is_done: true,
            sort_order: 0,
            responsible_name: null,
            responsible_user_id: null,
            due_date: null,
            updated_at: "2026-12-29T12:00:00.000Z",
          },
        ],
      }),
      AGORA,
    );
    expect(pronto.pendenciaPrincipal).toBe("Avançar para Parecer jurídico");
    expect(pronto.prazoFonte).toBe("processo");

    const concluido = resumirProcessoWorkflow(
      fonte({ status: "concluido", stage: "fiscalizacao", due_date: "2026-01-01" }),
      AGORA,
    );
    expect(concluido.atrasado).toBe(false);
    expect(concluido.parado).toBe(false);
    expect(concluido.faltamEtapas).toBe(0);
  });
});

describe("filtros, ordenação e resumo do workflow", () => {
  const maria = resumirProcessoWorkflow(fonte(), AGORA);
  const joao = resumirProcessoWorkflow(
    fonte({
      id: "p2",
      number: "PE-002/2026",
      title: "Serviço de limpeza",
      stage: "objeto",
      responsible_name: "João",
      responsible_user_id: "joao",
      due_date: "2027-02-01",
      updated_at: "2026-12-01T12:00:00.000Z",
      process_items: [],
    }),
    AGORA,
  );
  const rows = [joao, maria];

  it("filtro rápido comigo/atrasados/parados usa o responsável atual", () => {
    expect(correspondeFiltroRapido(maria, "comigo", "maria")).toBe(true);
    expect(correspondeFiltroRapido(maria, "atrasados", "maria")).toBe(true);
    expect(correspondeFiltroRapido(joao, "parados", "maria")).toBe(true);
    expect(correspondeFiltroRapido(joao, "comigo", "maria")).toBe(false);
  });

  it("busca sem acento, profissional e ordenações", () => {
    const base = {
      busca: "aquisicao maria",
      status: "todos" as const,
      etapa: "todas" as const,
      modalidade: "todas",
      profissional: "todos",
    };
    expect(filtrarProcessosBase(rows, base).map((r) => r.id)).toEqual(["p1"]);
    expect(
      filtrarProcessosBase(rows, { ...base, busca: "", profissional: "id:joao" }).map((r) => r.id),
    ).toEqual(["p2"]);
    expect(ordenarProcessos(rows, "prazo").map((r) => r.id)).toEqual(["p1", "p2"]);
    expect(ordenarProcessos(rows, "parado").map((r) => r.id)).toEqual(["p2", "p1"]);
    expect(ordenarProcessos(rows, "responsavel").map((r) => r.id)).toEqual(["p2", "p1"]);
    expect(ordenarProcessos(rows, "etapa").map((r) => r.id)).toEqual(["p2", "p1"]);
  });

  it("resumo e gargalo contam só ativos nas etapas", () => {
    const resumo = resumirWorkflow(rows);
    expect(resumo).toMatchObject({
      total: 2,
      emAndamento: 2,
      atrasados: 1,
      parados: 1,
      semResponsavel: 0,
    });
    expect(resumo.gargalo.find((g) => g.id === "pesquisa")?.total).toBe(1);
    expect(resumo.gargalo.find((g) => g.id === "objeto")?.total).toBe(1);
    expect(profissionaisDosProcessos(rows).map((p) => p.nome)).toEqual(["João", "Maria"]);
  });
});

describe("resumirProcessoWorkflowAgregado (A5)", () => {
  it("produz a mesma linha que o caminho com checklist completo", () => {
    const completa = fonte();
    const { process_items: _itens, ...base } = completa;
    const agregada = resumirProcessoWorkflowAgregado(
      {
        ...base,
        itens_etapa_atual: completa.process_items.filter((i) => i.stage === completa.stage),
        etapas_presentes: [...new Set(completa.process_items.map((i) => i.stage))],
        ultima_atividade: "2026-12-29T12:00:00.000Z",
      },
      AGORA,
    );
    expect(agregada).toEqual(resumirProcessoWorkflow(completa, AGORA));
  });
});

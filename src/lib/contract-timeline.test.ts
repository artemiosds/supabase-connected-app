import { describe, expect, it } from "vitest";
import {
  buildContractTimeline,
  filterContractTimeline,
  formatarDataHoraEvento,
  groupContractTimelineByMonth,
  type ContractTimelineInput,
} from "./contract-timeline";

function entrada(overrides: Partial<ContractTimelineInput> = {}): ContractTimelineInput {
  return {
    contract: {
      id: "ct-1",
      number: "045/2026",
      object: "Fornecimento de medicamentos",
      instrument_type: "contrato",
      supplier_id: "sup-1",
      total_value: 100000,
      start_date: "2026-01-15",
      end_date: "2027-01-14",
      status: "vigente",
      created_at: "2026-01-10T13:00:00.000Z",
      created_by: "user-1",
    },
    supplierName: "Farmacêutica Brasil Ltda",
    amendments: [],
    generatedDocuments: [],
    commitments: [],
    contractItems: [],
    movements: [],
    supplierDocuments: [],
    alertDeliveries: [],
    auditEvents: [],
    actorNames: new Map([
      ["user-1", "Ana Paula"],
      ["user-2", "Bruno Gestor"],
    ]),
    showTestData: false,
    canOpenDocuments: true,
    canOpenSupplier: true,
    ...overrides,
  };
}

describe("buildContractTimeline", () => {
  it("posiciona aditivo/empenho/certidao na data do fato e mostra o registro tardio", () => {
    const eventos = buildContractTimeline(
      entrada({
        amendments: [
          {
            id: "ad-1",
            number: "1º Termo Aditivo",
            kind: "prorrogacao",
            signed_at: "2026-11-20",
            created_at: "2026-12-29T14:00:00.000Z",
            created_by: "user-1",
            new_end_date: "2027-07-14",
            value_change: 0,
            notes: null,
          },
        ],
        commitments: [
          {
            id: "em-1",
            number: "2026NE000123",
            amount: 50000,
            issued_on: "2026-12-01",
            status: "active",
            notes: null,
            created_at: "2026-12-01T15:00:00.000Z",
            created_by: "user-1",
            cancelled_at: null,
            cancelled_by: null,
            cancellation_reason: null,
          },
        ],
        supplierDocuments: [
          {
            id: "doc-1",
            supplier_id: "sup-1",
            title: "Certidão Negativa de Débitos Trabalhistas",
            document_type: "cndt",
            issue_date: "2026-10-05",
            expires_at: "2027-04-03",
            status: "active",
            created_at: "2026-12-20T12:00:00.000Z",
            created_by: "user-1",
          },
          {
            id: "doc-outro",
            supplier_id: "sup-2",
            title: "Certidão de outro fornecedor",
            document_type: null,
            issue_date: "2026-12-01",
            expires_at: null,
            status: "active",
            created_at: "2026-12-01T12:00:00.000Z",
            created_by: null,
          },
        ],
      }),
    );

    // Mais recente primeiro pela data do fato, não pela do registro.
    expect(eventos.map((evento) => evento.id)).toEqual([
      "empenho:em-1",
      "aditivo:ad-1",
      "certidao:doc-1",
      "contrato:ct-1",
    ]);
    const aditivo = eventos[1]!;
    expect(aditivo.dateOnly).toBe(true);
    expect(formatarDataHoraEvento(aditivo)).toBe("20/11/2026");
    expect(aditivo.summary).toContain("assinado em 20/11/2026");
    expect(aditivo.summary).toContain("registrado em 29/12/2026");
    // Empenho registrado no mesmo dia da emissão não ganha sufixo.
    expect(eventos[0]!.summary).not.toContain("registrado em");
    expect(eventos[2]!.summary).toContain("válida até 03/04/2027");
    expect(eventos[2]!.summary).toContain("registrado em 20/12/2026");
  });

  it("agrega minuta vinculada, ordem agrupada, estorno, alerta e auditoria escopada", () => {
    const eventos = buildContractTimeline(
      entrada({
        amendments: [
          {
            id: "ad-1",
            number: "1º Termo Aditivo",
            kind: "acrescimo",
            signed_at: "2026-06-01",
            created_at: "2026-06-01T12:00:00.000Z",
            created_by: "user-1",
            new_end_date: null,
            value_change: 10000,
            notes: null,
          },
        ],
        generatedDocuments: [
          {
            id: "min-1",
            title: "Minuta do 1º Termo Aditivo",
            status: "signed",
            document_type: "aditivo",
            amendment_id: "ad-1",
            created_at: "2026-05-28T12:00:00.000Z",
            created_by: "user-1",
            signed_at: "2026-06-01T12:00:00.000Z",
          },
        ],
        contractItems: [
          { id: "item-1", line_number: 1, description: "Dipirona 500mg", unit: "comprimido" },
        ],
        movements: [
          {
            id: "mov-1",
            contract_item_id: "item-1",
            movement_type: "consumption",
            quantity: 100,
            unit_value_snapshot: 2,
            reason: "Reposição da farmácia",
            reference_number: "OF 010/2026",
            created_at: "2026-07-10T12:00:00.000Z",
            created_by: "user-2",
          },
          {
            id: "mov-2",
            contract_item_id: "item-1",
            movement_type: "consumption",
            quantity: 5,
            unit_value_snapshot: 2,
            reason: "Consumo sem ordem",
            reference_number: null,
            created_at: "2026-07-11T12:00:00.000Z",
            created_by: "user-2",
          },
          {
            id: "mov-3",
            contract_item_id: "item-1",
            movement_type: "reversal",
            quantity: 10,
            unit_value_snapshot: 2,
            reason: "Quantidade divergente",
            reference_number: "OF 010/2026",
            created_at: "2026-07-12T12:00:00.000Z",
            created_by: "user-1",
          },
        ],
        alertDeliveries: [
          {
            id: "al-1",
            alert_level: "90",
            due_on: "2027-01-14",
            sent_at: "2026-10-16T12:00:00.000Z",
            recipient_user_id: "user-2",
            recipient_role: "responsavel",
            read_at: "2026-10-16T15:00:00.000Z",
            action_at: null,
          },
          {
            id: "al-2",
            alert_level: "180",
            due_on: "2027-01-14",
            sent_at: "2026-07-18T12:00:00.000Z",
            recipient_user_id: "user-desconhecido",
            recipient_role: null,
            read_at: null,
            action_at: null,
          },
        ],
        auditEvents: [
          {
            id: "au-1",
            action: "UPDATE",
            actor_id: "user-1",
            created_at: "2026-08-01T12:00:00.000Z",
            details: { changed_fields: ["end_date", "total_value"], notes: "conteúdo sigiloso" },
            entity: "contracts",
            entity_id: "ct-1",
          },
          {
            id: "au-2",
            action: "UPDATE",
            actor_id: "user-1",
            created_at: "2026-08-02T12:00:00.000Z",
            details: { changed_fields: ["number"] },
            entity: "contracts",
            entity_id: "ct-outro",
          },
        ],
      }),
    );

    const porId = new Map(eventos.map((evento) => [evento.id, evento]));
    expect(porId.get("minuta:min-1")?.summary).toContain("aditivo 1º Termo Aditivo");
    expect(porId.get("minuta:min-1")?.link).toEqual({
      label: "Abrir minuta",
      destino: "rota",
      to: "/documentos",
      search: { documento: "min-1" },
    });
    // Consumo sem referência não vira ordem; a ordem soma só o consumo dela.
    expect(porId.get("ordem:OF 010/2026")?.summary).toContain("R$");
    expect(porId.get("ordem:OF 010/2026")?.actorName).toBe("Bruno Gestor");
    expect(eventos.filter((evento) => evento.kind === "ordem")).toHaveLength(2);
    expect(porId.get("ordem-estorno:mov-3")?.summary).toContain("Estorno de consumo");
    // Alerta com destinatário resolvido e marco; sem Fase 1, papel degrada.
    expect(porId.get("alerta:al-1")?.summary).toContain("90 dias antes do vencimento");
    expect(porId.get("alerta:al-1")?.summary).toContain("Bruno Gestor");
    expect(porId.get("alerta:al-1")?.summary).toContain("lido em 16/10/2026");
    expect(porId.get("alerta:al-2")?.summary).toContain("destinatário vinculado");
    // Auditoria só do contrato/objetos vinculados, só nomes de campos.
    expect(porId.has("auditoria:au-1")).toBe(true);
    expect(porId.has("auditoria:au-2")).toBe(false);
    expect(porId.get("auditoria:au-1")?.summary).toContain("campos: end_date, total_value");
    expect(porId.get("auditoria:au-1")?.summary).not.toContain("sigiloso");
    expect(porId.get("auditoria:au-1")?.searchText).not.toContain("sigiloso");
  });

  it("oculta objetos de teste e a auditoria deles quando a alternância está desligada", () => {
    const base = entrada({
      amendments: [
        {
          id: "ad-teste",
          number: "TESTE FICTÍCIO 001",
          kind: "outro",
          signed_at: "2026-06-01",
          created_at: "2026-06-01T12:00:00.000Z",
          created_by: null,
          new_end_date: null,
          value_change: 0,
          notes: null,
        },
      ],
      commitments: [
        {
          id: "em-teste",
          number: "TESTE-001",
          amount: 1,
          issued_on: "2026-06-02",
          status: "active",
          notes: null,
          created_at: "2026-06-02T12:00:00.000Z",
          created_by: null,
          cancelled_at: null,
          cancelled_by: null,
          cancellation_reason: null,
        },
      ],
      auditEvents: [
        {
          id: "au-teste",
          action: "INSERT",
          actor_id: null,
          created_at: "2026-06-01T12:00:00.000Z",
          details: {},
          entity: "contract_amendments",
          entity_id: "ad-teste",
        },
      ],
    });

    const ocultos = buildContractTimeline(base);
    expect(ocultos.map((evento) => evento.kind)).toEqual(["contrato"]);

    const visiveis = buildContractTimeline({ ...base, showTestData: true });
    expect(visiveis.map((evento) => evento.id)).toContain("aditivo:ad-teste");
    expect(visiveis.map((evento) => evento.id)).toContain("auditoria:au-teste");
  });

  it("sem módulos habilitados, minuta e certidão ficam sem link", () => {
    const eventos = buildContractTimeline(
      entrada({
        canOpenDocuments: false,
        canOpenSupplier: false,
        generatedDocuments: [
          {
            id: "min-1",
            title: "Minuta",
            status: "draft",
            document_type: null,
            amendment_id: null,
            created_at: "2026-05-28T12:00:00.000Z",
            created_by: null,
            signed_at: null,
          },
        ],
        supplierDocuments: [
          {
            id: "doc-1",
            supplier_id: "sup-1",
            title: "Certidão",
            document_type: null,
            issue_date: null,
            expires_at: null,
            status: "active",
            created_at: "2026-05-01T12:00:00.000Z",
            created_by: null,
          },
        ],
      }),
    );
    expect(eventos.find((evento) => evento.kind === "minuta")?.link).toBeNull();
    expect(eventos.find((evento) => evento.kind === "certidao")?.link).toBeNull();
  });
});

describe("agrupamento e filtro da linha do tempo", () => {
  it("agrupa por mês/ano do mais recente e filtra por tipo e texto sem acento", () => {
    const eventos = buildContractTimeline(
      entrada({
        amendments: [
          {
            id: "ad-1",
            number: "1º Termo Aditivo",
            kind: "prorrogacao",
            signed_at: "2026-12-20",
            created_at: "2026-12-20T12:00:00.000Z",
            created_by: "user-1",
            new_end_date: null,
            value_change: 0,
            notes: "Prorrogação excepcional",
          },
        ],
        alertDeliveries: [
          {
            id: "al-1",
            alert_level: "30",
            due_on: "2027-01-14",
            sent_at: "2026-12-15T15:00:00.000Z",
            recipient_user_id: "user-2",
            recipient_role: "responsavel",
            read_at: null,
            action_at: null,
          },
        ],
      }),
    );

    const grupos = groupContractTimelineByMonth(eventos, "America/Sao_Paulo");
    expect(grupos.map((grupo) => grupo.key)).toEqual(["2026-12", "2026-01"]);
    expect(grupos[0]!.label).toContain("2026");
    expect(grupos[0]!.events.map((evento) => evento.kind)).toEqual(["aditivo", "alerta"]);

    expect(filterContractTimeline(eventos, "alerta", "").map((e) => e.id)).toEqual(["alerta:al-1"]);
    expect(filterContractTimeline(eventos, "todos", "prorrogacao excepcional")).toHaveLength(1);
    expect(filterContractTimeline(eventos, "todos", "ana paula").length).toBeGreaterThan(0);
    expect(filterContractTimeline(eventos, "empenho", "")).toEqual([]);
  });
  it("rascunho só gera elaboração iniciada; cancelado registra o descarte", () => {
    const eventos = buildContractTimeline(
      entrada({
        amendments: [
          {
            id: "ad-rascunho",
            number: "2º Termo Aditivo",
            kind: "composto",
            signed_at: null,
            created_at: "2026-12-20T14:00:00.000Z",
            created_by: "user-1",
            new_end_date: null,
            value_change: 0,
            notes: "Justificativa em elaboração",
            status: "rascunho",
            effects: [
              { kind: "prorrogacao", new_end_date: "2027-12-31" },
              { kind: "acrescimo", value_change: 5000 },
            ],
          },
          {
            id: "ad-cancelado",
            number: "3º Termo Aditivo",
            kind: "acrescimo",
            signed_at: null,
            created_at: "2026-12-10T14:00:00.000Z",
            created_by: "user-1",
            new_end_date: null,
            value_change: 0,
            notes: null,
            status: "cancelado",
            effects: [{ kind: "acrescimo", value_change: 1000 }],
            cancelled_at: "2026-12-12T14:00:00.000Z",
            cancelled_by: "user-2",
            cancellation_reason: "Objeto revisto",
          },
        ],
        auditEvents: [
          {
            id: "aud-1",
            action: "update",
            actor_id: "user-1",
            created_at: "2026-12-21T14:00:00.000Z",
            details: { changed_fields: ["effects"] },
            entity: "contract_amendments",
            entity_id: "ad-rascunho",
          },
        ],
      }),
    );
    const aditivos = eventos.filter((evento) => evento.kind === "aditivo");
    expect(aditivos.map((evento) => evento.id)).toEqual([
      "aditivo-elaboracao:ad-rascunho",
      "aditivo-cancelado:ad-cancelado",
      "aditivo-elaboracao:ad-cancelado",
    ]);
    expect(aditivos[0]!.summary).toContain("elaboração iniciada");
    expect(aditivos[0]!.summary).not.toContain("5.000");
    expect(eventos.some((evento) => evento.kind === "auditoria")).toBe(false);
  });
});

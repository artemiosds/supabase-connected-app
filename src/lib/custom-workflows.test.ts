import { beforeEach, describe, expect, it } from "vitest";
import {
  calcularSlaInstancia,
  consolidarAnotacoesEtapa,
  filtrarInstanciasFluxo,
  gravarAnotacaoChecklist,
  lerAnotacoesChecklist,
  normalizarEtapasFluxo,
  normalizarTipoEntidade,
  obterChaveStorageChecklistNotes,
  paginarInstanciasFluxo,
  rotuloTipoEntidade,
  sanitizarAnotacaoChecklist,
  validarModeloFluxo,
} from "./custom-workflows";

describe("custom-workflows", () => {
  it("normaliza etapas removendo vazias, ajustando ordem e descrições", () => {
    const etapas = normalizarEtapasFluxo([
      { name: "  Abertura ", description: "  Iniciar o fluxo  " },
      { name: "   ", description: "ignorar" },
      { name: "Análise", description: "" },
    ]);

    expect(etapas).toEqual([
      { name: "Abertura", description: "Iniciar o fluxo", sort_order: 0 },
      { name: "Análise", description: null, sort_order: 1 },
    ]);
  });

  it("valida nome curto, ausência de etapas e nomes repetidos", () => {
    expect(validarModeloFluxo({ name: "AB", etapas: [{ name: "Etapa 1" }] })).toBe(
      "Informe um nome com pelo menos 3 caracteres.",
    );
    expect(validarModeloFluxo({ name: "Fluxo de teste", etapas: [] })).toBe(
      "Adicione pelo menos uma etapa ao fluxo.",
    );
    expect(
      validarModeloFluxo({
        name: "Fluxo de teste",
        etapas: [{ name: "Análise" }, { name: " analise " }],
      }),
    ).toBe("As etapas não podem ter nomes repetidos.");
  });

  it("aceita modelo válido", () => {
    expect(
      validarModeloFluxo({
        name: "Fluxo de serviços internos",
        etapas: [
          { name: "Solicitação", description: "Unidade requisitante" },
          { name: "Aprovação", description: "Gestão" },
          { name: "Conclusão", description: "" },
        ],
      }),
    ).toBeNull();
  });

  it("normaliza tipos de vínculo desconhecidos para outro", () => {
    expect(normalizarTipoEntidade("processo")).toBe("processo");
    expect(normalizarTipoEntidade("inexistente")).toBe("outro");
    expect(normalizarTipoEntidade(null)).toBe("outro");
    expect(rotuloTipoEntidade("contrato")).toBe("Contrato / Ata");
    expect(rotuloTipoEntidade("desconhecido")).toBe("Outro tipo");
  });
});

describe("filtros e paginação de instâncias", () => {
  const instancias = [
    {
      id: "1",
      title: "Aquisição de material",
      template_name: "Fluxo de compras",
      entity_label: "Processo 2026/001",
      entity_type: "processo",
      status: "em_andamento",
      due_date: "2026-11-01",
      assigned_to: "u1",
    },
    {
      id: "2",
      title: "Renovação de contrato",
      template_name: "Fluxo de contratos",
      entity_label: null,
      entity_type: "contrato",
      status: "concluido",
      due_date: "2026-12-20",
      assigned_to: null,
    },
    {
      id: "3",
      title: "Parecer interno",
      template_name: "Fluxo de serviços",
      entity_label: "Chamado 99",
      entity_type: "outro",
      status: "em_andamento",
      due_date: "2026-12-30",
      assigned_to: "u2",
    },
  ];

  it("filtra por busca no título e no vínculo", () => {
    expect(
      filtrarInstanciasFluxo(instancias, { busca: "material" }, "2026-12-01").map((i) => i.id),
    ).toEqual(["1"]);
    expect(
      filtrarInstanciasFluxo(instancias, { busca: "chamado" }, "2026-12-01").map((i) => i.id),
    ).toEqual(["3"]);
  });

  it("filtra atrasados apenas em andamento com prazo vencido", () => {
    expect(
      filtrarInstanciasFluxo(instancias, { status: "atrasados" }, "2026-12-01").map((i) => i.id),
    ).toEqual(["1"]);
  });

  it("filtra por responsável atribuído e não atribuído", () => {
    expect(
      filtrarInstanciasFluxo(instancias, { responsavel: "u2" }, "2026-12-01").map((i) => i.id),
    ).toEqual(["3"]);
    expect(
      filtrarInstanciasFluxo(instancias, { responsavel: "nao_atribuido" }, "2026-12-01").map(
        (i) => i.id,
      ),
    ).toEqual(["2"]);
  });

  it("filtra por tipo de vínculo", () => {
    expect(
      filtrarInstanciasFluxo(instancias, { tipoEntidade: "contrato" }, "2026-12-01").map(
        (i) => i.id,
      ),
    ).toEqual(["2"]);
  });

  it("pagina em blocos de 9 e limita páginas inválidas", () => {
    const itens = Array.from({ length: 20 }, (_, i) => i + 1);
    const primeira = paginarInstanciasFluxo(itens, 1, 9);
    expect(primeira.itensPaginados).toHaveLength(9);
    expect(primeira.totalPaginas).toBe(3);
    expect(primeira.indiceInicio).toBe(1);
    expect(primeira.indiceFim).toBe(9);

    const ultima = paginarInstanciasFluxo(itens, 99, 9);
    expect(ultima.itensPaginados).toHaveLength(2);
    expect(ultima.indiceInicio).toBe(19);
    expect(ultima.indiceFim).toBe(20);

    const abaixo = paginarInstanciasFluxo(itens, 0, 9);
    expect(abaixo.indiceInicio).toBe(1);

    const vazio = paginarInstanciasFluxo([], 3, 9);
    expect(vazio.itensPaginados).toHaveLength(0);
    expect(vazio.totalPaginas).toBe(1);
    expect(vazio.indiceInicio).toBe(0);
  });
});

describe("SLA e gargalos", () => {
  const hoje = "2026-12-02";

  it("classifica atraso com singular e plural", () => {
    const um = calcularSlaInstancia({ status: "em_andamento", due_date: "2026-12-01" }, hoje);
    expect(um.nivel).toBe("atrasado");
    expect(um.rotulo).toBe("Atrasado há 1 dia");
    expect(um.diasRestantes).toBe(-1);

    const tres = calcularSlaInstancia({ status: "em_andamento", due_date: "2026-11-29" }, hoje);
    expect(tres.rotulo).toBe("Atrasado há 3 dias");
  });

  it("classifica vencimento hoje e prazos críticos", () => {
    expect(calcularSlaInstancia({ status: "em_andamento", due_date: hoje }, hoje).rotulo).toBe(
      "Vence hoje",
    );
    const umDia = calcularSlaInstancia({ status: "em_andamento", due_date: "2026-12-03" }, hoje);
    expect(umDia.nivel).toBe("critico");
    expect(umDia.rotulo).toBe("Vence em 1 dia");
    const doisDias = calcularSlaInstancia({ status: "em_andamento", due_date: "2026-12-04" }, hoje);
    expect(doisDias.nivel).toBe("critico");
    expect(doisDias.rotulo).toBe("Vence em 2 dias");
  });

  it("classifica atenção, regular e sem prazo", () => {
    expect(
      calcularSlaInstancia({ status: "em_andamento", due_date: "2026-12-09" }, hoje).nivel,
    ).toBe("atencao");
    expect(
      calcularSlaInstancia({ status: "em_andamento", due_date: "2026-12-20" }, hoje).nivel,
    ).toBe("regular");
    const semPrazo = calcularSlaInstancia({ status: "em_andamento", due_date: null }, hoje);
    expect(semPrazo.nivel).toBe("sem_prazo");
    expect(semPrazo.diasRestantes).toBeNull();
  });

  it("trata fluxo concluído sem alerta", () => {
    const concluido = calcularSlaInstancia({ status: "concluido", due_date: "2026-12-01" }, hoje);
    expect(concluido.nivel).toBe("regular");
    expect(concluido.rotulo).toBe("Concluído");
    expect(concluido.diasRestantes).toBeNull();
    expect(concluido.alertaGargalo).toBe(false);
  });

  it("conta dias na etapa e sinaliza gargalo a partir de 5 dias", () => {
    const cincoDias = calcularSlaInstancia(
      { status: "em_andamento", due_date: "2026-12-20", updated_at: "2026-11-27T14:00:00Z" },
      hoje,
    );
    expect(cincoDias.diasNaEtapa).toBe(5);
    expect(cincoDias.alertaGargalo).toBe(true);

    const doisDias = calcularSlaInstancia(
      { status: "em_andamento", due_date: "2026-12-20", updated_at: "2026-11-30T09:00:00Z" },
      hoje,
    );
    expect(doisDias.diasNaEtapa).toBe(2);
    expect(doisDias.alertaGargalo).toBe(false);
  });

  it("filtra apenas fluxos críticos", () => {
    const lista = [
      {
        id: "critico",
        title: "Vence hoje",
        template_name: "Fluxo",
        entity_label: null,
        entity_type: "processo",
        status: "em_andamento",
        due_date: hoje,
        assigned_to: "u1",
      },
      {
        id: "atrasado",
        title: "Atrasado",
        template_name: "Fluxo",
        entity_label: null,
        entity_type: "processo",
        status: "em_andamento",
        due_date: "2026-11-01",
        assigned_to: "u1",
      },
      {
        id: "regular",
        title: "Tranquilo",
        template_name: "Fluxo",
        entity_label: null,
        entity_type: "processo",
        status: "em_andamento",
        due_date: "2026-12-20",
        assigned_to: "u1",
      },
    ];

    expect(
      filtrarInstanciasFluxo(lista, { status: "criticos" }, hoje).map((item) => item.id),
    ).toEqual(["critico"]);
  });
});

describe("anotações do checklist", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("sanitiza texto e limita a 300 caracteres", () => {
    expect(sanitizarAnotacaoChecklist("  texto   com   espaços  ")).toBe("texto com espaços");
    const longo = "a".repeat(400);
    expect(sanitizarAnotacaoChecklist(longo)).toHaveLength(300);
  });

  it("persiste e recupera anotações por item, isolando por Secretaria e instância", () => {
    gravarAnotacaoChecklist("t1", "i1", "item-1", "Conferido no sistema");
    gravarAnotacaoChecklist("t1", "i1", "item-2", "Aguardando assinatura");

    const mapa = lerAnotacoesChecklist("t1", "i1");
    expect(mapa["item-1"]?.texto).toBe("Conferido no sistema");
    expect(mapa["item-2"]?.texto).toBe("Aguardando assinatura");
    expect(lerAnotacoesChecklist("t2", "i1")).toEqual({});
    expect(lerAnotacoesChecklist("t1", "i2")).toEqual({});

    const chave = obterChaveStorageChecklistNotes("t1", "i1");
    expect(chave).toBe("primus_wf_notes__t1__i1");
    expect(window.localStorage.getItem(chave)).toContain("item-1");
  });

  it("remove a anotação quando o texto fica vazio", () => {
    gravarAnotacaoChecklist("t1", "i1", "item-1", "Observação");
    const depois = gravarAnotacaoChecklist("t1", "i1", "item-1", "   ");
    expect(depois["item-1"]).toBeUndefined();
    expect(lerAnotacoesChecklist("t1", "i1")).toEqual({});
  });

  it("consolida apenas itens com anotação", () => {
    gravarAnotacaoChecklist("t1", "i1", "item-1", "Documento correto");
    const anotacoes = lerAnotacoesChecklist("t1", "i1");
    const bloco = consolidarAnotacoesEtapa(
      [
        { id: "item-1", name: "Certidão" },
        { id: "item-2", name: "Parecer" },
      ],
      anotacoes,
    );
    expect(bloco).toBe("• Certidão: Documento correto");
  });
});

describe("SLA com data real de entrada na etapa", () => {
  it("prioriza entered_at sobre updated_at", () => {
    const sla = calcularSlaInstancia(
      {
        status: "em_andamento",
        due_date: "2026-12-20",
        updated_at: "2026-12-01T10:00:00Z",
        started_at: "2026-11-01T10:00:00Z",
      },
      "2026-12-02",
      5,
      "2026-11-20T09:00:00Z",
    );
    expect(sla.diasNaEtapa).toBe(12);
    expect(sla.alertaGargalo).toBe(true);
  });
});

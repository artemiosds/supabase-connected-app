import { describe, expect, it } from "vitest";
import {
  filtrarInstanciasFluxo,
  normalizarEtapasFluxo,
  normalizarTipoEntidade,
  paginarInstanciasFluxo,
  rotuloTipoEntidade,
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

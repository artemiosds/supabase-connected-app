import { describe, expect, it } from "vitest";
import {
  calcularQualidadeDados,
  filtrarQualidadeParaUsuario,
  type ContratoQualidade,
  type EntradaQualidadeDados,
} from "./data-quality";

// Quarta-feira, para prazos em dias úteis determinísticos.
const hoje = new Date(2026, 11, 9);

const contrato = (overrides: Partial<ContratoQualidade> = {}): ContratoQualidade => ({
  id: "c1",
  number: "045/2026",
  supplier_id: "s1",
  status: "vigente",
  start_date: "2026-01-05",
  end_date: "2027-01-04",
  total_value: 10000,
  modality: "pregao",
  instrument_type: "contrato",
  manager_user_id: "gestor-1",
  inspector_user_id: "fiscal-1",
  manager_name: "Gestora Um",
  inspector_name: "Fiscal Um",
  pncp_control_number: "1505304-2-000045/2026",
  pncp_published_at: "2026-01-20",
  ...overrides,
});

const entrada = (overrides: Partial<EntradaQualidadeDados> = {}): EntradaQualidadeDados => ({
  contratos: [contrato()],
  fornecedores: [{ id: "s1", legal_name: "Fornecedor Exemplo LTDA", trade_name: null }],
  aditivos: [],
  minutasAditivos: [],
  empenhos: [{ contract_id: "c1", amount: 10000, status: "active" }],
  documentosFornecedor: [],
  itensContrato: [],
  movimentacoesItens: [],
  providenciasRenovacao: [],
  hoje,
  ...overrides,
});

const tipos = (resultado: ReturnType<typeof calcularQualidadeDados>) =>
  resultado.itens.map((item) => item.tipo);

describe("qualidade de dados contínua", () => {
  it("contrato completo não gera item e o vazio é distinto de fonte indisponível", () => {
    const resultado = calcularQualidadeDados(entrada());
    expect(resultado.total).toBe(0);
    expect(resultado.grupos).toEqual([]);
    expect(resultado.fontesIndisponiveis).toEqual([]);
  });

  it("sinaliza sem gestor e sem fiscal com responsável e prazo pela regra única", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [
          contrato({ manager_user_id: null, manager_name: "Nome Livre", inspector_user_id: null }),
        ],
      }),
    );
    expect(tipos(resultado)).toEqual(["sem_fiscal", "sem_gestor"]);
    const semGestor = resultado.itens.find((item) => item.tipo === "sem_gestor")!;
    expect(semGestor.responsavel.papel).toBe("admin");
    expect(semGestor.responsavel.userId).toBeNull();
    expect(semGestor.detalhe).toContain("texto livre");
    // 10 dias úteis a partir de 09/12/2026 (quarta) = 23/12/2026.
    expect(semGestor.prazoSugerido).toBe("2026-12-23");
    const semFiscal = resultado.itens.find((item) => item.tipo === "sem_fiscal")!;
    expect(semFiscal.responsavel.papel).toBe("admin");
    expect(semFiscal.acao.kind).toBe("editar_contrato");
    expect(semFiscal.acao.href).toBe("/contratos?contrato=c1&corrigir=fiscal");
    expect(semFiscal.link.href).toBe("/contratos?contrato=c1");
  });

  it("sem fiscal com gestor vinculado sugere o gestor, não a Administração", () => {
    const resultado = calcularQualidadeDados(
      entrada({ contratos: [contrato({ inspector_user_id: null, inspector_name: null })] }),
    );
    expect(resultado.itens).toHaveLength(1);
    expect(resultado.itens[0]!.responsavel).toMatchObject({
      papel: "gestor",
      userId: "gestor-1",
      nome: "Gestora Um",
    });
  });

  it("contrato sem empenho entra como base incompleta; com empenho sai da fila ao recalcular", () => {
    const semEmpenho = calcularQualidadeDados(entrada({ empenhos: [] }));
    expect(tipos(semEmpenho)).toEqual(["sem_empenho"]);
    expect(semEmpenho.itens[0]!.acao.kind).toBe("registrar_empenho");
    expect(semEmpenho.itens[0]!.acao.href).toContain("corrigir=empenho");
    const corrigido = calcularQualidadeDados(entrada());
    expect(tipos(corrigido)).not.toContain("sem_empenho");
  });

  it("aditivo sem minuta entra; minuta vinculada (não cancelada) remove; cancelada não conta", () => {
    const aditivos = [
      {
        id: "a1",
        contract_id: "c1",
        number: "1º Termo Aditivo",
        kind: "prorrogacao",
        signed_at: "2026-11-01",
        new_end_date: "2027-06-30",
      },
    ];
    const semMinuta = calcularQualidadeDados(entrada({ aditivos }));
    expect(tipos(semMinuta)).toEqual(["aditivo_sem_minuta"]);
    expect(semMinuta.itens[0]!.acao.href).toContain("/documentos?aditivo=a1");
    const cancelada = calcularQualidadeDados(
      entrada({
        aditivos,
        minutasAditivos: [{ id: "m1", amendment_id: "a1", status: "cancelled" }],
      }),
    );
    expect(tipos(cancelada)).toEqual(["aditivo_sem_minuta"]);
    const comMinuta = calcularQualidadeDados(
      entrada({ aditivos, minutasAditivos: [{ id: "m2", amendment_id: "a1", status: "draft" }] }),
    );
    expect(comMinuta.total).toBe(0);
    // Fase 7: rascunho/cancelado não são aditivo formal para a fila.
    for (const status of ["rascunho", "cancelado"]) {
      const emElaboracao = calcularQualidadeDados(
        entrada({ aditivos: aditivos.map((aditivo) => ({ ...aditivo, status })) }),
      );
      expect(tipos(emElaboracao)).not.toContain("aditivo_sem_minuta");
    }
  });

  it("certidão vencida de fornecedor contratado entra; certidão nova válida suprime a antiga", () => {
    const vencida = {
      id: "d1",
      supplier_id: "s1",
      document_type: "certidao_federal",
      expires_at: "2026-11-30",
    };
    const resultado = calcularQualidadeDados(entrada({ documentosFornecedor: [vencida] }));
    expect(tipos(resultado)).toEqual(["certidao_vencida"]);
    expect(resultado.itens[0]!.responsavel.papel).toBe("fiscal");
    expect(resultado.itens[0]!.acao.href).toContain("/fornecedores?fornecedor=");
    const renovada = calcularQualidadeDados(
      entrada({
        documentosFornecedor: [
          vencida,
          {
            id: "d2",
            supplier_id: "s1",
            document_type: "certidao_federal",
            expires_at: "2027-05-31",
          },
        ],
      }),
    );
    expect(renovada.total).toBe(0);
  });

  it("certidão vencida de fornecedor sem contrato vigente não polui a fila", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [contrato({ status: "encerrado" })],
        documentosFornecedor: [
          { id: "d1", supplier_id: "s1", document_type: "fgts", expires_at: "2026-01-31" },
        ],
      }),
    );
    expect(resultado.total).toBe(0);
  });

  it("saldo divergente quando a base de itens não fecha com o valor contratado", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        itensContrato: [
          { id: "i1", contract_id: "c1", quantity_total: 10, unit_value: 900, total_value: 9000 },
        ],
      }),
    );
    expect(tipos(resultado)).toEqual(["saldo_divergente"]);
    expect(resultado.itens[0]!.detalhe).toContain("diferença de");
    expect(resultado.itens[0]!.acao.kind).toBe("conferir_saldo");
  });

  it("saldo divergente quando o consumo supera o empenhado ativo", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        empenhos: [{ contract_id: "c1", amount: 4000, status: "active" }],
        itensContrato: [
          { id: "i1", contract_id: "c1", quantity_total: 10, unit_value: 1000, total_value: 10000 },
        ],
        movimentacoesItens: [{ contract_item_id: "i1", movement_type: "consumption", quantity: 5 }],
      }),
    );
    expect(tipos(resultado)).toEqual(["saldo_divergente"]);
    expect(resultado.itens[0]!.severidade).toBe("alta");
    expect(resultado.itens[0]!.detalhe).toContain("acima do empenhado");
  });

  it("empenho integral antecipado com consumo parcial não é divergência", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        itensContrato: [
          { id: "i1", contract_id: "c1", quantity_total: 10, unit_value: 1000, total_value: 10000 },
        ],
        movimentacoesItens: [{ contract_item_id: "i1", movement_type: "consumption", quantity: 3 }],
      }),
    );
    expect(resultado.total).toBe(0);
  });

  it("sem publicação PNCP usa o limite legal do art. 94 como prazo", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [contrato({ pncp_control_number: null, pncp_published_at: null })],
      }),
    );
    expect(tipos(resultado)).toEqual(["sem_publicacao_pncp"]);
    expect(resultado.itens[0]!.severidade).toBe("alta");
    expect(resultado.itens[0]!.prazoRotulo).toContain("Limite legal");
    expect(resultado.itens[0]!.acao.kind).toBe("espelho_pncp");
  });

  it("vencido sem renovação entra; providência recente ou prorrogação registrada suprime", () => {
    const vencido = contrato({ end_date: "2026-11-30" });
    const resultado = calcularQualidadeDados(entrada({ contratos: [vencido] }));
    expect(tipos(resultado)).toEqual(["vencido_sem_renovacao"]);
    expect(resultado.itens[0]!.acao.kind).toBe("renovacao");

    const comProvidencia = calcularQualidadeDados(
      entrada({
        contratos: [vencido],
        providenciasRenovacao: [{ contract_id: "c1", started_at: "2026-10-15T10:00:00Z" }],
      }),
    );
    expect(comProvidencia.total).toBe(0);

    const prorrogado = calcularQualidadeDados(
      entrada({
        contratos: [vencido],
        aditivos: [
          {
            id: "a1",
            contract_id: "c1",
            number: "1º Termo Aditivo",
            kind: "prorrogacao",
            signed_at: "2026-11-20",
            new_end_date: "2027-11-30",
          },
        ],
        minutasAditivos: [{ id: "m1", amendment_id: "a1", status: "signed" }],
      }),
    );
    expect(prorrogado.total).toBe(0);
  });

  it("agrupa por tipo com contagens e ordena por severidade/prazo", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [
          contrato({ id: "c1", number: "001/2026", inspector_user_id: null }),
          contrato({
            id: "c2",
            number: "002/2026",
            inspector_user_id: null,
            end_date: "2026-11-30",
          }),
        ],
        empenhos: [
          { contract_id: "c1", amount: 100, status: "active" },
          { contract_id: "c2", amount: 100, status: "active" },
        ],
      }),
    );
    expect(resultado.total).toBe(3);
    const grupoFiscal = resultado.grupos.find((grupo) => grupo.tipo === "sem_fiscal")!;
    expect(grupoFiscal.total).toBe(2);
    expect(resultado.itens[0]!.tipo).toBe("vencido_sem_renovacao");
  });

  it("calcula 13 pendências nas 8 categorias, sem fonte indisponível", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [
          // sem gestor, sem fiscal, sem empenho e sem PNCP (4)
          contrato({
            id: "c1",
            number: "001/2026",
            manager_user_id: null,
            manager_name: null,
            inspector_user_id: null,
            inspector_name: null,
            pncp_control_number: null,
            pncp_published_at: null,
          }),
          // saldo divergente e vencido sem renovação (2)
          contrato({ id: "c2", number: "002/2026", end_date: "2026-11-30" }),
          // sem gestor, sem fiscal, sem empenho e sem PNCP (4)
          contrato({
            id: "c3",
            number: "003/2026",
            manager_user_id: null,
            manager_name: null,
            inspector_user_id: null,
            inspector_name: null,
            pncp_control_number: null,
            pncp_published_at: null,
          }),
          // sem fiscal (1)
          contrato({ id: "c4", number: "004/2026", inspector_user_id: null, inspector_name: null }),
        ],
        aditivos: [
          {
            id: "a1",
            contract_id: "c1",
            number: "1º Termo Aditivo",
            kind: "reajuste",
            signed_at: "2026-11-01",
            new_end_date: null,
          },
        ],
        minutasAditivos: [],
        empenhos: [
          { contract_id: "c2", amount: 10000, status: "active" },
          { contract_id: "c4", amount: 10000, status: "active" },
        ],
        documentosFornecedor: [
          {
            id: "d1",
            supplier_id: "s1",
            document_type: "certidao_federal",
            expires_at: "2026-11-30",
          },
        ],
        itensContrato: [
          { id: "i2", contract_id: "c2", quantity_total: 10, unit_value: 900, total_value: 9000 },
        ],
        movimentacoesItens: [],
        providenciasRenovacao: [],
      }),
    );

    expect(resultado.total).toBe(13);
    expect(resultado.fontesIndisponiveis).toEqual([]);
    expect(resultado.grupos).toHaveLength(8);
    expect(new Set(tipos(resultado))).toEqual(
      new Set([
        "sem_gestor",
        "sem_fiscal",
        "sem_empenho",
        "aditivo_sem_minuta",
        "certidao_vencida",
        "saldo_divergente",
        "sem_publicacao_pncp",
        "vencido_sem_renovacao",
      ]),
    );
    expect(resultado.grupos.reduce((soma, grupo) => soma + grupo.total, 0)).toBe(13);
  });

  it("fonte indisponível degrada sem inventar item nem esconder o aviso", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [contrato({ end_date: "2026-11-30" })],
        aditivos: null,
        empenhos: null,
        minutasAditivos: null,
        itensContrato: null,
      }),
    );
    expect(resultado.total).toBe(0);
    expect(resultado.fontesIndisponiveis.join(" ")).toContain("empenhos");
    expect(resultado.fontesIndisponiveis.join(" ")).toContain("minutas");
    expect(resultado.fontesIndisponiveis.join(" ")).toContain("itens");
    expect(resultado.fontesIndisponiveis.join(" ")).toContain("aditivos");
  });

  it("recorte do painel mostra só o responsável e, para admin, os itens da Administração", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [contrato({ manager_user_id: null, inspector_user_id: null })],
        empenhos: [],
      }),
    );
    // sem_gestor/sem_fiscal/sem_empenho: todos da Administração (órfão).
    expect(filtrarQualidadeParaUsuario(resultado.itens, "outra-pessoa", false)).toEqual([]);
    expect(filtrarQualidadeParaUsuario(resultado.itens, "admin-1", true)).toHaveLength(3);

    const doGestor = calcularQualidadeDados(
      entrada({ contratos: [contrato({ inspector_user_id: null })] }),
    );
    expect(filtrarQualidadeParaUsuario(doGestor.itens, "gestor-1", false)).toHaveLength(1);
    expect(filtrarQualidadeParaUsuario(doGestor.itens, "fiscal-9", false)).toEqual([]);
  });

  it("contrato inativo ou ainda não iniciado não gera pendência operacional", () => {
    const resultado = calcularQualidadeDados(
      entrada({
        contratos: [
          contrato({
            id: "c1",
            status: "arquivado",
            manager_user_id: null,
            inspector_user_id: null,
          }),
          contrato({
            id: "c2",
            number: "099/2027",
            start_date: "2027-02-01",
            end_date: "2028-01-31",
            pncp_control_number: null,
            pncp_published_at: null,
          }),
        ],
        empenhos: [],
      }),
    );
    expect(resultado.total).toBe(0);
  });
});

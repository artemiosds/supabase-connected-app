import { describe, expect, it } from "vitest";
import {
  bloqueiosProvaProcesso,
  EVIDENCIA_VAZIA,
  itemChecklistDoDocumento,
  itensBaixaveisPorDocumentos,
  type ContextoProvaProcesso,
} from "./process-evidence";

const ctx = (extra: Partial<ContextoProvaProcesso> = {}): ContextoProvaProcesso => ({
  evidencia: EVIDENCIA_VAZIA,
  excecoes: [],
  contratosVinculados: 0,
  itensSemPrecoAprovado: 0,
  totalDotacoes: 1,
  ...extra,
});

describe("prova mínima do processo", () => {
  it("publicação sem registro bloqueia; registro ou exceção libera", () => {
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "publicacao",
        destino: "julgamento",
        contexto: ctx(),
      }),
    ).toHaveLength(1);
    expect(
      bloqueiosProvaProcesso({
        modalidade: "dispensa",
        stage: "publicacao",
        destino: "assinatura",
        contexto: ctx({
          evidencia: {
            ...EVIDENCIA_VAZIA,
            publication_channel: "diario_oficial",
            publication_date: "2026-12-30",
            result_supplier_name: "Alfa",
            result_value: 100,
          },
        }),
      }),
    ).toEqual([]);
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "publicacao",
        destino: "julgamento",
        contexto: ctx({ excecoes: ["publicacao"] }),
      }),
    ).toEqual([]);
  });

  it("resultado exigido ao entrar em contratação em qualquer modalidade", () => {
    for (const [modalidade, stage] of [
      ["pregao", "julgamento"],
      ["dispensa", "publicacao"],
      ["adesao_ata", "conclusao"],
    ] as const) {
      const bloqueios = bloqueiosProvaProcesso({
        modalidade,
        stage,
        destino: "assinatura",
        contexto: ctx({
          evidencia: {
            ...EVIDENCIA_VAZIA,
            publication_channel: "pncp",
            publication_date: "2026-12-30",
          },
        }),
      });
      expect(bloqueios.join(" ")).toMatch(/vencedor|escolhido/);
    }
  });

  it("contrato exigido para fiscalizar; legado já em fiscalização não é punido", () => {
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "assinatura",
        destino: "fiscalizacao",
        contexto: ctx(),
      }),
    ).toHaveLength(1);
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "assinatura",
        destino: "fiscalizacao",
        contexto: ctx({ contratosVinculados: 1 }),
      }),
    ).toEqual([]);
    // Sem destino (já na fiscalização/concluindo) não há bloqueio retroativo.
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "fiscalizacao",
        destino: null,
        contexto: ctx(),
      }),
    ).toEqual([]);
  });

  it("preço aprovado e dotação bloqueiam no ponto certo ou com exceção", () => {
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "pesquisa",
        destino: "parecer",
        contexto: ctx({ itensSemPrecoAprovado: 2 }),
      }),
    ).toHaveLength(1);
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "pesquisa",
        destino: "parecer",
        contexto: ctx({ itensSemPrecoAprovado: 2, excecoes: ["preco_aprovado"] }),
      }),
    ).toEqual([]);
    expect(
      bloqueiosProvaProcesso({
        modalidade: "dispensa",
        stage: "conclusao",
        destino: "publicacao",
        contexto: ctx({ totalDotacoes: 0 }),
      }),
    ).toHaveLength(1);
    expect(
      bloqueiosProvaProcesso({
        modalidade: "dispensa",
        stage: "conclusao",
        destino: "publicacao",
        contexto: ctx({ totalDotacoes: 0, excecoes: ["dotacao"] }),
      }),
    ).toEqual([]);
  });

  it("antes da migration não finge trava", () => {
    expect(
      bloqueiosProvaProcesso({
        modalidade: "pregao",
        stage: "publicacao",
        destino: "julgamento",
        contexto: ctx({ evidenciaIndisponivel: true }),
      }),
    ).toEqual([]);
  });
});

describe("documento assinado baixa só o item correspondente", () => {
  const itens = [
    { id: "1", title: "DFD — Documento de Formalização da Demanda", is_done: false },
    { id: "2", title: "Previsão no PCA", is_done: false },
    { id: "3", title: "Parecer jurídico", is_done: false },
    { id: "4", title: "Manifestação do controle interno", is_done: false },
    { id: "5", title: "Homologação", is_done: false },
  ];
  it("DFD não baixa PCA; parecer não baixa controle interno", () => {
    expect(itemChecklistDoDocumento("dfd", itens)?.id).toBe("1");
    expect(itemChecklistDoDocumento("parecer_juridico", itens)?.id).toBe("3");
    expect(itemChecklistDoDocumento("homologacao", itens)?.id).toBe("5");
  });
  it("sem correspondência clara não baixa nada", () => {
    expect(itemChecklistDoDocumento("documento_generico", itens)).toBeNull();
    const r = itensBaixaveisPorDocumentos(["dfd", "custom"], itens);
    expect(r.itens.map((i) => i.id)).toEqual(["1"]);
    expect(r.documentosSemCorrespondencia).toBe(1);
  });
});

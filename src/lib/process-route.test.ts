import { describe, expect, it } from "vitest";
import {
  checklistDoRoteiro,
  etapaAnteriorAplicavel,
  etapasAplicaveisProcesso,
  nomeEtapaModalidade,
  proximaEtapaAplicavel,
  roteiroDaModalidade,
} from "./contratacao";
import { progressoProcessoTexto } from "./process-detail-workflow";
import { resumirProcessoWorkflow } from "./process-workflow-board";
import {
  calcularProgressoFluxoProcesso,
  validarTransicaoEtapa,
} from "./process-stage-transition-helper";

const itensDe = (modalidade: string) =>
  checklistDoRoteiro(modalidade).map((i) => ({ ...i, is_done: false }));

describe("roteiro por modalidade", () => {
  it("pregão, concorrência e outro percorrem as 10 etapas com julgamento estruturado", () => {
    for (const modalidade of ["pregao", "concorrencia", "outro"]) {
      expect(roteiroDaModalidade(modalidade).etapas).toHaveLength(10);
      const julgamento = checklistDoRoteiro(modalidade)
        .filter((i) => i.stage === "julgamento")
        .map((i) => i.title);
      expect(julgamento).toEqual([
        "Sessão pública / abertura das propostas",
        "Julgamento das propostas",
        "Habilitação",
        "Recursos",
        "Adjudicação",
        "Homologação",
      ]);
    }
  });

  it("dispensa pula ETP, TR e julgamento", () => {
    const etapas = roteiroDaModalidade("dispensa").etapas;
    expect(etapas).toEqual([
      "planejamento",
      "pesquisa",
      "parecer",
      "conclusao",
      "publicacao",
      "assinatura",
      "fiscalizacao",
    ]);
    const titulos = checklistDoRoteiro("dispensa").map((i) => i.title);
    expect(titulos).toContain("Justificativa e fundamento da dispensa");
    expect(titulos).toContain("Publicação do ato de dispensa");
    expect(nomeEtapaModalidade("dispensa", "publicacao")).toBe("Publicação do ato");
  });

  it("inexigibilidade tem inviabilidade, razão da escolha e comprovação de preço", () => {
    const titulos = checklistDoRoteiro("inexigibilidade").map((i) => i.title);
    expect(titulos).toContain("Justificativa da inviabilidade de competição");
    expect(titulos).toContain("Razão da escolha do fornecedor");
    expect(titulos).toContain("Comprovação de preço praticado");
    expect(roteiroDaModalidade("inexigibilidade").etapas).not.toContain("julgamento");
  });

  it("adesão a ata tem vantagem, anuência, aceite e preço, sem parecer/publicação/julgamento", () => {
    expect(roteiroDaModalidade("adesao_ata").etapas).toEqual([
      "planejamento",
      "objeto",
      "pesquisa",
      "conclusao",
      "assinatura",
      "fiscalizacao",
    ]);
    const titulos = checklistDoRoteiro("adesao_ata").map((i) => i.title);
    expect(titulos).toContain("Justificativa da vantagem da adesão");
    expect(titulos).toContain("Anuência do órgão gerenciador");
    expect(titulos).toContain("Aceite do fornecedor");
    expect(nomeEtapaModalidade("adesao_ata", "objeto")).toBe("Anuência e aceite");
  });

  it("avanço e devolução seguem o roteiro, pulando não aplicáveis", () => {
    const itens = itensDe("dispensa");
    expect(proximaEtapaAplicavel("dispensa", "planejamento", itens)).toBe("pesquisa");
    expect(etapaAnteriorAplicavel("dispensa", "pesquisa", itens)).toBe("planejamento");
    expect(proximaEtapaAplicavel("adesao_ata", "conclusao", itensDe("adesao_ata"))).toBe(
      "assinatura",
    );
    expect(proximaEtapaAplicavel("pregao", "publicacao", itensDe("pregao"))).toBe("julgamento");
  });

  it("legado com item fora do roteiro mantém as 10 etapas", () => {
    const legado = [
      ...itensDe("dispensa"),
      {
        stage: "julgamento" as const,
        title: "Julgamento das propostas",
        sort_order: 0,
        is_done: false,
      },
    ];
    const aplicaveis = etapasAplicaveisProcesso("dispensa", "planejamento", legado);
    expect(aplicaveis.legado).toBe(true);
    expect(aplicaveis.etapas).toHaveLength(10);
    expect(proximaEtapaAplicavel("dispensa", "planejamento", legado)).toBe("estudos");
  });

  it("etapa atual fora do roteiro entra na lista para não prender o processo", () => {
    const aplicaveis = etapasAplicaveisProcesso("dispensa", "estudos", []);
    expect(aplicaveis.etapas).toContain("estudos");
    expect(proximaEtapaAplicavel("dispensa", "estudos", [])).toBe("pesquisa");
    expect(etapaAnteriorAplicavel("dispensa", "estudos", [])).toBe("planejamento");
  });

  it("progresso conta só etapas aplicáveis", () => {
    expect(progressoProcessoTexto("pesquisa", itensDe("dispensa"), undefined, "dispensa")).toBe(
      "Etapa 2 de 7 · faltam 5 etapa(s) · nesta etapa 0/2 itens",
    );
    const prog = calcularProgressoFluxoProcesso(
      "pesquisa",
      itensDe("adesao_ata").map((i) => ({ ...i, title: i.title })),
      undefined,
      "adesao_ata",
    );
    expect(prog.totalEtapas).toBe(6);
    expect(prog.etapaAtualNumero).toBe(3);
    expect(prog.etapasStatus.map((e) => e.id)).not.toContain("julgamento");
  });

  it("cartão da lista usa roteiro e marca legado", () => {
    const base = {
      id: "p1",
      number: "001/2026",
      title: "Objeto",
      stage: "planejamento" as const,
      status: "em_andamento",
      priority: "normal",
      requesting_unit: null,
      responsible_name: "Maria",
      responsible_user_id: null,
      estimated_value: 1000,
      due_date: null,
      updated_at: new Date().toISOString(),
    };
    const item = (stage: string, title: string) => ({
      stage,
      title,
      is_done: false,
      sort_order: 0,
      responsible_name: null,
      responsible_user_id: null,
      due_date: null,
      updated_at: new Date().toISOString(),
    });
    const novo = resumirProcessoWorkflow({
      ...base,
      modality: "dispensa",
      process_items: itensDe("dispensa").map((i) => item(i.stage, i.title)),
    });
    expect(novo.totalEtapas).toBe(7);
    expect(novo.roteiroLegado).toBe(false);
    expect(novo.etapaNome).toBe("Demanda e justificativa");

    const legado = resumirProcessoWorkflow({
      ...base,
      modality: "dispensa",
      process_items: [item("planejamento", "DFD"), item("julgamento", "Julgamento")],
    });
    expect(legado.totalEtapas).toBe(10);
    expect(legado.roteiroLegado).toBe(true);
  });

  it("validação de transição aponta destino do roteiro", () => {
    const resultado = validarTransicaoEtapa(
      {
        id: "p1",
        stage: "planejamento",
        modality: "dispensa",
        estimated_value: 1000,
        responsible_name: "Maria",
        due_date: "2026-12-31",
      },
      itensDe("dispensa").map((i) => ({
        ...i,
        is_done: i.stage === "planejamento",
      })),
    );
    expect(resultado.podeAvancar).toBe(true);
    expect(resultado.etapaDestinoNome).toBe("Pesquisa de preços");
  });
});

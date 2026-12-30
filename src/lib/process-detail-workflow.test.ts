import { describe, expect, it } from "vitest";
import {
  acaoPrincipalProcesso,
  interpretarPassagensProcesso,
  motivoBloqueioConclusaoProcesso,
  progressoProcessoTexto,
} from "./process-detail-workflow";

describe("detalhe que conduz", () => {
  it("progresso único honesto", () => {
    expect(
      progressoProcessoTexto("pesquisa", [
        { stage: "pesquisa", is_done: true },
        { stage: "pesquisa", is_done: false },
      ]),
    ).toBe("Etapa 4 de 10 · faltam 6 etapa(s) · nesta etapa 1/2 itens");
    expect(progressoProcessoTexto("fiscalizacao", [], "concluido")).toContain("faltam 0");
  });
  it("ação principal por etapa e checklist", () => {
    expect(acaoPrincipalProcesso("pesquisa", 1).tipo).toBe("itens_precos");
    expect(acaoPrincipalProcesso("estudos", 1).tipo).toBe("documentos");
    expect(acaoPrincipalProcesso("pesquisa", 0).tipo).toBe("avancar");
    expect(acaoPrincipalProcesso("fiscalizacao", 0).tipo).toBe("concluir");
  });
  it("conclusão só sem pendência no checklist inteiro", () => {
    expect(
      motivoBloqueioConclusaoProcesso("fiscalizacao", [
        { stage: "fiscalizacao", is_done: false },
        { stage: "fiscalizacao", is_done: false },
      ]),
    ).toBe("Conclua os itens pendentes da etapa para concluir");
    expect(
      motivoBloqueioConclusaoProcesso("fiscalizacao", [
        { stage: "fiscalizacao", is_done: true },
        { stage: "parecer", is_done: false },
      ]),
    ).toBe("Conclua os itens pendentes do checklist para concluir");
    expect(
      motivoBloqueioConclusaoProcesso("fiscalizacao", [{ stage: "fiscalizacao", is_done: true }]),
    ).toBeNull();
    expect(motivoBloqueioConclusaoProcesso("fiscalizacao", [], "concluido")).toBe(
      "Processo já concluído",
    );
  });
  it("histórico só de passagens reais", () => {
    const eventos = interpretarPassagensProcesso([
      {
        id: "1",
        action: "process.stage_returned",
        actor_id: "u1",
        created_at: "2026-12-30T12:00:00Z",
        details: {
          from_stage: "parecer",
          to_stage: "pesquisa",
          next_responsible_name: "Maria",
          note: "Falta cotação",
        },
      },
      {
        id: "2",
        action: "UPDATE",
        actor_id: null,
        created_at: "2026-12-30T12:00:00Z",
        details: {},
      },
    ]);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ devolucao: true, nota: "Falta cotação" });
  });
});

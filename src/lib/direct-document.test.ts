import { describe, expect, it } from "vitest";
import {
  contagemModelosAprovadosPorFinalidade,
  finalidadeDoTipoModelo,
  lacunasObrigatorias,
  modelosAprovadosDaFinalidade,
  rotuloInstrumento,
} from "@/lib/direct-document";

const modelo = (parcial: Record<string, unknown>) => ({
  id: "m1",
  title: "Modelo",
  template_type: "notificacao",
  is_active: true,
  version: 2,
  governance_status: "approved",
  approved_version: 2,
  ...parcial,
});

describe("documento direto por finalidade", () => {
  it("classifica tipos em linguagem do setor", () => {
    expect(finalidadeDoTipoModelo("term_addendum_renewal")).toBe("aditivo");
    expect(finalidadeDoTipoModelo("contrato")).toBe("contrato-ata");
    expect(finalidadeDoTipoModelo("notificacao")).toBe("oficio-notificacao");
    expect(finalidadeDoTipoModelo("tr")).toBe("processo");
    expect(finalidadeDoTipoModelo("desconhecido")).toBe("outro");
  });

  it("só modelo aprovado utilizável aparece; rascunho e arquivado ficam fora", () => {
    const modelos = [
      modelo({ id: "ok", title: "Ofício aprovado" }),
      modelo({ id: "rascunho", governance_status: "draft", approved_version: null }),
      modelo({ id: "arquivado", governance_status: "archived" }),
      modelo({ id: "inativo", is_active: false }),
      modelo({ id: "despacho", template_type: "despacho" }),
    ];
    expect(modelosAprovadosDaFinalidade(modelos, "oficio-notificacao").map((m) => m.id)).toEqual([
      "ok",
    ]);
    const contagem = contagemModelosAprovadosPorFinalidade(modelos);
    expect(contagem["oficio-notificacao"]).toBe(1);
    expect(contagem.despacho).toBe(1);
    expect(contagem.aditivo).toBe(0);
  });

  it("cabeça em rascunho com versão aprovada anterior continua utilizável", () => {
    const modelos = [modelo({ governance_status: "draft", version: 3, approved_version: 2 })];
    expect(modelosAprovadosDaFinalidade(modelos, "oficio-notificacao")).toHaveLength(1);
  });

  it("lacuna obrigatória vazia é listada uma vez pelo rótulo", () => {
    expect(
      lacunasObrigatorias(
        [
          { key: "objeto", label: "Objeto", required: true },
          { key: "prazo", label: "Prazo", required: true },
          { key: "obs", label: "Observação" },
        ],
        { objeto: "  ", prazo: "30 dias" },
      ),
    ).toEqual(["Objeto"]);
  });

  it("ata é rotulada como ata, nunca como contrato", () => {
    expect(rotuloInstrumento("ata_registro_precos", "ATA-001/2026")).toBe("Ata ATA-001/2026");
    expect(rotuloInstrumento("ata_registro_precos", "001/2026", true)).toBe("Ata nº 001/2026");
    expect(rotuloInstrumento("contrato", "001/2026", true)).toBe("Contrato nº 001/2026");
    expect(rotuloInstrumento(null, "001/2026")).toBe("Contrato 001/2026");
  });
});

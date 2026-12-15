import { describe, expect, it } from "vitest";
import { sugerirDadosContrato } from "./contract-process-prefill";

describe("reaproveitamento de dados do processo no contrato", () => {
  const modalidades = { pregao: "Pregão", dispensa: "Dispensa" };

  it("sugere objeto e modalidade sem inventar valor, fornecedor ou vigência", () => {
    expect(
      sugerirDadosContrato(
        { title: "Compra", description: "Material hospitalar", modality: "pregao" },
        modalidades,
      ),
    ).toEqual({ object: "MATERIAL HOSPITALAR", modality: "pregao" });
  });

  it("utiliza o título quando a descrição está vazia", () => {
    expect(
      sugerirDadosContrato({ title: "Compra de insumos", description: " " }, modalidades),
    ).toEqual({ object: "COMPRA DE INSUMOS" });
  });

  it("não trunca objeto longo nem aceita modalidade desconhecida", () => {
    expect(
      sugerirDadosContrato({ title: "a".repeat(501), modality: "outra" }, modalidades),
    ).toBeNull();
    expect(sugerirDadosContrato(undefined, modalidades)).toBeNull();
  });
});

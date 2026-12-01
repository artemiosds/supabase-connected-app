import { describe, expect, it } from "vitest";
import {
  normalizarEtapasFluxo,
  normalizarTipoEntidade,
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

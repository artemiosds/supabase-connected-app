import { describe, expect, it } from "vitest";
import { getModuleGuide, preferredAiFeature } from "./module-guide";

describe("orientação contextual", () => {
  it("prioriza o recurso correspondente à tela apenas quando autorizado", () => {
    expect(preferredAiFeature("/processos", ["assistant", "documents"])).toBe("documents");
    expect(preferredAiFeature("/processos", ["assistant"])).toBe("assistant");
    expect(preferredAiFeature("/contratos", [])).toBe("");
  });

  it("não reconhece rotas desconhecidas nem propriedades herdadas", () => {
    expect(getModuleGuide("/admin-master")).toBeUndefined();
    expect(getModuleGuide("constructor")).toBeUndefined();
    expect(getModuleGuide("/fornecedores/")?.feature).toBe("supplier_documents");
  });
});

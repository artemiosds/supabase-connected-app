import { describe, expect, it } from "vitest";
import { contextualRecordId, getModuleGuide, preferredAiFeature } from "./module-guide";

describe("orientação contextual", () => {
  it("sugere somente registros já encontrados na consulta autorizada", () => {
    expect(contextualRecordId("/processos", "?processo=p1", "documents", ["p1"])).toBe("p1");
    expect(contextualRecordId("/processos", "?processo=p2", "documents", ["p1"])).toBe("");
    expect(contextualRecordId("/fornecedores", "?fornecedor=f1", "documents", ["f1"])).toBe("");
    expect(
      contextualRecordId("/contratos", "?contrato=c1", "contract_monitoring", ["c1"]),
    ).toBe("c1");
    expect(contextualRecordId("/admin-master", "?processo=p1", "documents", ["p1"])).toBe("");
  });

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

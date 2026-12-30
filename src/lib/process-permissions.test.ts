import { describe, expect, it } from "vitest";
import {
  PROCESS_PERMISSION_LEGACY_EQUIVALENT,
  PROCESS_ROLE_PERMISSIONS,
  motivoSemPermissaoProcesso,
  permissaoParaAvancarDe,
  permissaoParaChecklistDe,
  processCapabilitiesFromCodes,
  processCapabilitiesFromDocumentCapabilities,
  temPermissaoProcesso,
} from "./process-permissions";

describe("permissões próprias de processo", () => {
  it("equivalência de backfill preserva quem opera, sem excesso nem perda", () => {
    expect(PROCESS_PERMISSION_LEGACY_EQUIVALENT).toEqual({
      "processes:create": "documents:create",
      "processes:transition": "documents:update",
      "processes:opinion": "documents:update",
      "processes:authorize": "documents:update",
    });
    for (const slug of ["admin", "manager", "operator", "pregoeiro", "fiscal"]) {
      expect(PROCESS_ROLE_PERMISSIONS[slug]).toHaveLength(4);
    }
    expect(PROCESS_ROLE_PERMISSIONS["viewer"]).toEqual([]);
    expect(PROCESS_ROLE_PERMISSIONS["controle_interno"]).toEqual([]);
    expect(PROCESS_ROLE_PERMISSIONS["operador-contratos"]).not.toContain("processes:create");
    expect(PROCESS_ROLE_PERMISSIONS["operador-contratos"]).toContain("processes:transition");
  });

  it("fallback antes da migration deriva de documents:*", () => {
    expect(
      processCapabilitiesFromDocumentCapabilities({ can_create: true, can_update: false }),
    ).toEqual({ create: true, transition: false, opinion: false, authorize: false });
    expect(
      processCapabilitiesFromDocumentCapabilities({ can_create: false, can_update: true }),
    ).toEqual({ create: false, transition: true, opinion: true, authorize: true });
  });

  it("ato por etapa: parecer, autorização/julgamento e tramitação", () => {
    expect(permissaoParaAvancarDe("parecer")).toBe("processes:opinion");
    expect(permissaoParaAvancarDe("conclusao")).toBe("processes:authorize");
    expect(permissaoParaAvancarDe("julgamento")).toBe("processes:authorize");
    expect(permissaoParaAvancarDe("pesquisa")).toBe("processes:transition");
    expect(permissaoParaChecklistDe("parecer")).toBe("processes:opinion");
  });

  it("capacidade desconhecida não libera; negada traz motivo legível", () => {
    expect(temPermissaoProcesso(null, "processes:create")).toBe(false);
    expect(motivoSemPermissaoProcesso(null, "processes:create")).toContain("criar demanda");
    const caps = processCapabilitiesFromCodes(["processes:transition"]);
    expect(temPermissaoProcesso(caps, "processes:opinion")).toBe(false);
    expect(motivoSemPermissaoProcesso(caps, "processes:opinion")).toContain("emitir parecer");
    expect(motivoSemPermissaoProcesso(caps, "processes:transition")).toBeNull();
  });
});

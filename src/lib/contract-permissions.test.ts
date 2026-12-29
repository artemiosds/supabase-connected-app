import { describe, expect, it } from "vitest";
import {
  capabilitiesFromDocumentCapabilities,
  capabilitiesFromPermissionCodes,
  CONTRACT_PERMISSION_CODES,
  CONTRACT_PERMISSION_LEGACY_EQUIVALENT,
  CONTRACT_ROLE_PERMISSIONS,
} from "./contract-permissions";

describe("permissões próprias de contratos (Fase 2)", () => {
  it("cobre as 10 ações distintas no padrão modulo:acao", () => {
    expect(CONTRACT_PERMISSION_CODES).toEqual([
      "contracts:view",
      "contracts:create",
      "contracts:update",
      "contracts:delete",
      "amendments:create",
      "amendments:update",
      "commitments:create",
      "documents:generate",
      "documents:update",
      "reports:export",
    ]);
    for (const code of CONTRACT_PERMISSION_CODES) {
      expect(code).toMatch(/^[a-z]+:[a-z]+$/);
    }
  });

  it("documenta a equivalência com a permissão genérica anterior", () => {
    expect(CONTRACT_PERMISSION_LEGACY_EQUIVALENT).toEqual({
      "contracts:view": "documents:view",
      "contracts:create": "documents:create",
      "contracts:update": "documents:update",
      "contracts:delete": null,
      "amendments:create": "documents:update",
      "amendments:update": "documents:update",
      "commitments:create": "documents:update",
      "documents:generate": "documents:create",
      "documents:update": "documents:update",
      "reports:export": "documents:view",
    });
  });

  it("matriz: administrador tem tudo, inclusive excluir", () => {
    expect(CONTRACT_ROLE_PERMISSIONS["admin"]).toEqual([...CONTRACT_PERMISSION_CODES]);
  });

  it("matriz: nenhum outro papel exclui contrato", () => {
    for (const [slug, codes] of Object.entries(CONTRACT_ROLE_PERMISSIONS)) {
      if (slug === "admin") continue;
      expect(codes, slug).not.toContain("contracts:delete");
    }
  });

  it("matriz: Consulta e Controle Interno só veem e exportam", () => {
    for (const slug of ["viewer", "controle_interno", "controle-interno"]) {
      expect(CONTRACT_ROLE_PERMISSIONS[slug]).toEqual(["contracts:view", "reports:export"]);
    }
  });

  it("matriz: papéis operacionais preservam o alcance anterior, sem excluir", () => {
    for (const slug of ["manager", "operator", "pregoeiro", "fiscal", "operador-contratos"]) {
      expect(CONTRACT_ROLE_PERMISSIONS[slug]).toHaveLength(9);
      expect(CONTRACT_ROLE_PERMISSIONS[slug]).toContain("amendments:create");
      expect(CONTRACT_ROLE_PERMISSIONS[slug]).toContain("commitments:create");
      expect(CONTRACT_ROLE_PERMISSIONS[slug]).toContain("documents:generate");
    }
  });

  it("capacidades derivam dos códigos concedidos ao papel", () => {
    const caps = capabilitiesFromPermissionCodes(CONTRACT_ROLE_PERMISSIONS["viewer"] ?? []);
    expect(caps.contractsView).toBe(true);
    expect(caps.reportsExport).toBe(true);
    expect(caps.contractsCreate).toBe(false);
    expect(caps.amendmentsCreate).toBe(false);
    expect(caps.commitmentsCreate).toBe(false);
    expect(caps.documentsGenerate).toBe(false);
    expect(caps.contractsDelete).toBe(false);
  });

  it("fallback pré-migration reproduz o comportamento anterior (documents:*)", () => {
    // Consulta antiga: só documents:view.
    expect(
      capabilitiesFromDocumentCapabilities({
        can_view: true,
        can_create: false,
        can_update: false,
      }),
    ).toEqual(capabilitiesFromPermissionCodes(["contracts:view", "reports:export"]));

    // Quem criava documento gerava minuta e criava contrato, mas não
    // registrava aditivo/empenho (exigia documents:update).
    const criador = capabilitiesFromDocumentCapabilities({
      can_view: true,
      can_create: true,
      can_update: false,
    });
    expect(criador.contractsCreate).toBe(true);
    expect(criador.documentsGenerate).toBe(true);
    expect(criador.amendmentsCreate).toBe(false);
    expect(criador.commitmentsCreate).toBe(false);
    expect(criador.contractsDelete).toBe(false);

    // documents:update completo nunca concedia excluir contrato.
    const completo = capabilitiesFromDocumentCapabilities({
      can_view: true,
      can_create: true,
      can_update: true,
    });
    expect(completo.contractsDelete).toBe(false);
    expect(completo.amendmentsUpdate).toBe(true);
    expect(completo.documentsUpdate).toBe(true);
  });
});

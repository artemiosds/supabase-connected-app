import { describe, expect, it } from "vitest";
import {
  amendmentSnapshotDifferences,
  amendmentTemplateType,
  buildAmendmentOriginSnapshot,
} from "./amendment-document";

const origin = {
  amendment: {
    id: "a1",
    number: "001/2026",
    kind: "acrescimo",
    signed_at: "2026-12-01",
    new_end_date: null,
    value_change: 1000,
    notes: "Justificativa",
  },
  contract: {
    id: "c1",
    number: "010/2026",
    object: "Objeto",
    total_value: 11000,
    end_date: "2027-12-31",
    manager_name: "Gestor",
    inspector_name: "Fiscal",
    ordinance: null,
  },
  supplier: { id: "s1", legal_name: "Fornecedor", cnpj: "00.000.000/0001-00" },
  template: { id: "t1", version: 2 },
};

describe("amendment document link", () => {
  it("não sinaliza divergência quando a origem permanece igual", () => {
    expect(amendmentSnapshotDifferences(buildAmendmentOriginSnapshot(origin), origin)).toEqual([]);
  });
  it("sinaliza contrato e modelo alterados sem sobrescrever a minuta", () => {
    const changed = structuredClone(origin);
    changed.contract.total_value = 12000;
    changed.template.version = 3;
    expect(amendmentSnapshotDifferences(buildAmendmentOriginSnapshot(origin), changed)).toEqual([
      "Contrato: valor atualizado",
      "Modelo: versão",
    ]);
  });
  it("só mapeia modelo específico existente para prorrogação", () => {
    expect(amendmentTemplateType("prorrogacao")).toBe("term_addendum_renewal");
    expect(amendmentTemplateType("acrescimo")).toBeNull();
  });
});

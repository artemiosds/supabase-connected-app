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
  it("minuta do rascunho não desatualiza ao formalizar com os mesmos efeitos", () => {
    const rascunho = structuredClone(origin) as Omit<typeof origin, "amendment"> & {
      amendment: Omit<typeof origin.amendment, "new_end_date"> & {
        new_end_date: string | null;
        status: string;
        effects: unknown;
      };
    };
    rascunho.amendment = {
      ...origin.amendment,
      kind: "composto",
      value_change: 0,
      status: "rascunho",
      effects: [
        { kind: "prorrogacao", new_end_date: "2027-12-31" },
        { kind: "acrescimo", value_change: 1000 },
      ],
    };
    const formalizado: typeof rascunho = structuredClone(rascunho);
    formalizado.amendment.status = "formalizado";
    formalizado.amendment.value_change = 1000;
    formalizado.amendment.new_end_date = "2027-12-31";
    expect(
      amendmentSnapshotDifferences(buildAmendmentOriginSnapshot(rascunho), formalizado),
    ).toEqual([]);
    const editado: typeof rascunho = structuredClone(rascunho);
    editado.amendment.effects = [
      { kind: "prorrogacao", new_end_date: "2027-12-31" },
      { kind: "acrescimo", value_change: 1500 },
    ];
    expect(amendmentSnapshotDifferences(buildAmendmentOriginSnapshot(rascunho), editado)).toContain(
      "Aditivo: efeitos",
    );
    const cancelado: typeof rascunho = structuredClone(rascunho);
    cancelado.amendment.status = "cancelado";
    expect(
      amendmentSnapshotDifferences(buildAmendmentOriginSnapshot(rascunho), cancelado),
    ).toContain("Aditivo: situação (cancelado)");
  });
  it("só mapeia modelo específico existente para prorrogação", () => {
    expect(amendmentTemplateType("prorrogacao")).toBe("term_addendum_renewal");
    expect(amendmentTemplateType("acrescimo")).toBeNull();
    expect(
      amendmentTemplateType("composto", [{ kind: "prorrogacao", new_end_date: "2027-12-31" }]),
    ).toBe("term_addendum_renewal");
  });
});

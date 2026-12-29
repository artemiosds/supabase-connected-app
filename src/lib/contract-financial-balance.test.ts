import { describe, expect, it } from "vitest";
import {
  calculateContractFinancialBalance,
  calculateSupplierFinancialBalance,
} from "./contract-financial-balance";

describe("contract financial balance", () => {
  it("não inventa saldo cheio sem base de empenhos", () => {
    const result = calculateContractFinancialBalance({
      currentContractValue: 11000,
      amendments: [{ value_change: 1000 }],
      commitments: [],
      items: [{ total_value: 10000 }],
    });
    expect(result.originalValue).toBe(10000);
    expect(result.availableValue).toBeNull();
    expect(result.itemBalanceDifference).toBe(1000);
  });
  it("desconta somente empenhos ativos, sem dupla contagem de aditivos", () => {
    const result = calculateContractFinancialBalance({
      currentContractValue: 11000.1,
      amendments: [{ value_change: 1000.1 }],
      commitments: [
        { amount: 4000.05, status: "active" },
        { amount: 500, status: "cancelled" },
      ],
    });
    expect(result.committedValue).toBe(4000.05);
    expect(result.availableValue).toBe(7000.05);
  });
  it("fornecedor sinaliza base incompleta", () => {
    const result = calculateSupplierFinancialBalance([
      {
        status: "vigente",
        currentContractValue: 1000,
        commitments: [{ amount: 100, status: "active" }],
      },
      { status: "vigente", currentContractValue: 2000, commitments: [] },
      { status: "encerrado", currentContractValue: 9000, commitments: [] },
    ]);
    expect(result.availableValue).toBeNull();
    expect(result.incompleteContracts).toBe(1);
    expect(result.contractedValue).toBe(3000);
  });
});

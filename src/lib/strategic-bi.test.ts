import { describe, expect, it } from "vitest";
import { calculateStrategicBI, type BIContract } from "./strategic-bi";

const contract: BIContract = {
  id: "c1",
  number: "01",
  supplier_id: "s1",
  supplier_name: "Empresa",
  process_id: "p1",
  instrument_type: "contrato",
  total_value: 80,
  status: "active",
  start_date: "2026-01-01",
  end_date: "2027-01-01",
};
const base: Parameters<typeof calculateStrategicBI>[0] = {
  allContracts: [contract],
  selected: [contract],
  items: [],
  movements: [],
  processes: [{ id: "p1", status: "concluido", estimated_value: 100 }],
  documents: [],
  inspections: [],
  today: "2026-12-20",
};

describe("strategic BI", () => {
  it("compares all linked contracts and preserves negative differences", () => {
    const second = { ...contract, id: "c2", total_value: 40 };
    const result = calculateStrategicBI({
      ...base,
      allContracts: [contract, second],
      selected: [contract, second],
    });
    expect(result.difference).toBe(-20);
    expect(result.comparisons).toHaveLength(1);
    expect(calculateStrategicBI({ ...base, allContracts: [contract, second] }).comparisons).toEqual(
      [],
    );
  });
  it("does not mix price registration instruments with signed contract amounts", () => {
    const ata = { ...contract, id: "c2", instrument_type: "ata_registro_precos" };
    expect(
      calculateStrategicBI({ ...base, allContracts: [contract, ata], selected: [contract, ata] })
        .comparisons,
    ).toEqual([]);
  });
  it("projects net consumption with actual coverage and ignores adjustments", () => {
    const result = calculateStrategicBI({
      ...base,
      items: [
        {
          id: "i1",
          contract_id: "c1",
          description: "Item",
          unit: "un",
          quantity_total: 100,
          created_at: "2026-01-01",
        },
      ],
      movements: [
        {
          contract_item_id: "i1",
          movement_type: "consumption",
          quantity: 50,
          created_at: "2026-10-01",
        },
        {
          contract_item_id: "i1",
          movement_type: "consumption",
          quantity: 40,
          created_at: "2026-12-01",
        },
        {
          contract_item_id: "i1",
          movement_type: "reversal",
          quantity: 10,
          created_at: "2026-12-02",
        },
        {
          contract_item_id: "i1",
          movement_type: "adjustment",
          quantity: 10,
          created_at: "2026-12-03",
        },
      ],
    });
    expect(result.forecast[0]).toMatchObject({ balance: 20, level: "critico", days: 22 });
    expect(result.critical).toBe(1);
    expect(result.projected).toBe(1);
    expect(result.renewals).toBe(1);
  });
  it("does not forecast without sufficiently distributed observations", () => {
    const result = calculateStrategicBI({
      ...base,
      items: [
        {
          id: "i1",
          contract_id: "c1",
          description: "Item",
          unit: "un",
          quantity_total: 100,
          created_at: "2026-12-18",
        },
      ],
      movements: [
        {
          contract_item_id: "i1",
          movement_type: "consumption",
          quantity: 90,
          created_at: "2026-12-19",
        },
      ],
    });
    expect(result.forecast[0]).toMatchObject({ balance: 10, days: null });
    expect(result.projected).toBe(0);
  });
  it("groups by supplier identity and distinguishes missing sources", () => {
    const second = { ...contract, id: "c2", supplier_id: "s2" };
    const result = calculateStrategicBI({
      ...base,
      selected: [contract, second],
      allContracts: [contract, second],
      processes: null,
      documents: null,
      inspections: [{ contract_id: "c1", status: "aguardando_defesa" }],
    });
    expect(result.comparisonAvailable).toBe(false);
    expect(result.suppliers).toHaveLength(2);
    expect(result.suppliers[0]).toMatchObject({ expired: null, occurrences: 1 });
    expect(result.suppliers[1]).toMatchObject({ expired: null, occurrences: 0 });
  });
  it("returns no data for an empty filtered scope", () => {
    const result = calculateStrategicBI({ ...base, selected: [] });
    expect(result.forecast).toEqual([]);
    expect(result.suppliers).toEqual([]);
    expect(result.comparisons).toEqual([]);
    expect(result.renewals).toBe(0);
  });
});

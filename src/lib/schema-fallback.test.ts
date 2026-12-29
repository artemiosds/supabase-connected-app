import { describe, expect, it } from "vitest";
import { isMissingSchemaError } from "./schema-fallback";

describe("isMissingSchemaError", () => {
  it("reconhece coluna ausente no schema cache", () => {
    expect(
      isMissingSchemaError(
        {
          code: "PGRST204",
          message: "Could not find the 'amendment_id' column in the schema cache",
        },
        ["amendment_id"],
      ),
    ).toBe(true);
  });

  it("reconhece tabela e função ausentes", () => {
    expect(
      isMissingSchemaError(
        { code: "PGRST205", message: "Could not find the table 'public.contract_commitments'" },
        ["contract_commitments"],
      ),
    ).toBe(true);
    expect(
      isMissingSchemaError(
        {
          code: "PGRST202",
          message: "Could not find the function public.register_contract_commitment",
        },
        ["register_contract_commitment"],
      ),
    ).toBe(true);
  });

  it("não esconde erro real nem schema ausente de outro objeto", () => {
    expect(
      isMissingSchemaError(
        { code: "42501", message: "permission denied for table contract_commitments" },
        ["contract_commitments"],
      ),
    ).toBe(false);
    expect(
      isMissingSchemaError(
        {
          code: "PGRST204",
          message: "Could not find the 'outra_coluna' column in the schema cache",
        },
        ["amendment_id"],
      ),
    ).toBe(false);
    expect(isMissingSchemaError(new Error("network failure"), ["amendment_id"])).toBe(false);
  });
});

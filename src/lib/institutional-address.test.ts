import { describe, expect, it } from "vitest";
import { institutionalAddress } from "./institutional-address";

describe("sugestão de endereço institucional", () => {
  it("aproveita somente informações cadastradas", () => {
    expect(
      institutionalAddress({ street: " Rua A ", municipality: "Município", state: "PA" }),
    ).toBe("Rua A, Município - PA");
  });

  it("não inventa dados quando a ficha está incompleta", () => {
    expect(institutionalAddress(null)).toBe("");
    expect(institutionalAddress({ street: null, municipality: "Município", state: "PA" })).toBe("");
    expect(institutionalAddress({ street: "Rua A", municipality: " ", state: "PA" })).toBe("");
  });
});

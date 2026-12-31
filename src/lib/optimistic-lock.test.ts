import { describe, expect, it } from "vitest";
import { ehConflitoDeEdicao, mensagemConflitoEdicao } from "./optimistic-lock";

describe("trava otimista de edição", () => {
  it("escrita sem linha casada e sem erro é conflito", () => {
    expect(ehConflitoDeEdicao({ data: null, error: null })).toBe(true);
  });

  it("escrita com linha casada não é conflito", () => {
    expect(ehConflitoDeEdicao({ data: { id: "1" }, error: null })).toBe(false);
  });

  it("erro do banco não é conflito (é erro mesmo)", () => {
    expect(ehConflitoDeEdicao({ data: null, error: { message: "x" } })).toBe(false);
  });

  it("mensagem orienta recarregar e garante o digitado", () => {
    const mensagem = mensagemConflitoEdicao("contrato");
    expect(mensagem).toContain("contrato");
    expect(mensagem).toContain("recarregue");
    expect(mensagem).toContain("Nada do que você digitou foi apagado");
  });
});

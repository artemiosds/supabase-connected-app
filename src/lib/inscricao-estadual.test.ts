import { describe, expect, it } from "vitest";
import {
  formatarInscricaoEstadual,
  limparInscricaoEstadual,
  UFS_BRASIL,
  validarInscricaoEstadual,
} from "./inscricao-estadual";

describe("inscricao-estadual (SINTEGRA por UF)", () => {
  it("valida Inscrições Estaduais reais válidas de SP, RJ, MG, RS, PR, BA e DF", () => {
    expect(validarInscricaoEstadual("110.042.490.114", "SP")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("P-01100424.3/002", "SP")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("99.999.99-3", "RJ")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("062.307.904/0081", "MG")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("224/3658792", "RS")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("123.45678-50", "PR")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("123456-63", "BA")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("07300001001-09", "DF")).toEqual({ valido: true });
  });

  it("aceita ISENTO independentemente de maiúsculas/minúsculas ou espaços", () => {
    expect(validarInscricaoEstadual("ISENTO", "SP")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("isento", "RJ")).toEqual({ valido: true });
    expect(validarInscricaoEstadual("  Isento  ", "MG")).toEqual({ valido: true });
  });

  it("rejeita IE com tamanho incorreto ou dígito verificador adulterado", () => {
    const dvAdulterado = validarInscricaoEstadual("110.042.490.115", "SP");
    expect(dvAdulterado.valido).toBe(false);
    expect(dvAdulterado.mensagem).toBe("Inscrição Estadual inválida para a UF selecionada.");

    const tamanhoIncorreto = validarInscricaoEstadual("12345", "MG");
    expect(tamanhoIncorreto.valido).toBe(false);
  });

  it("rejeita UF inválida ou não informada", () => {
    expect(validarInscricaoEstadual("110042490114", "")).toEqual({
      valido: false,
      mensagem: "Selecione uma UF brasileira válida.",
    });
    expect(validarInscricaoEstadual("110042490114", "XX")).toEqual({
      valido: false,
      mensagem: "Selecione uma UF brasileira válida.",
    });
    expect(UFS_BRASIL).toHaveLength(27);
  });

  it("limpa e formata corretamente a Inscrição Estadual", () => {
    expect(limparInscricaoEstadual("123.456.789-01")).toBe("12345678901");
    expect(limparInscricaoEstadual("P-01100424.3/002")).toBe("P011004243002");
    expect(formatarInscricaoEstadual("110042490114", "SP")).toBe("110.042.490.114");
    expect(formatarInscricaoEstadual("isento", "SP")).toBe("ISENTO");
  });
});

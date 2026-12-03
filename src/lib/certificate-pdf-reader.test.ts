import { describe, expect, it } from "vitest";
import { analisarTextoCertidaoPdf } from "./certificate-pdf-reader";

describe("certificate-pdf-reader: extração de situação, validade e CNPJ", () => {
  it("reconhece CND Federal Positiva com efeitos de negativa e validade", () => {
    const res = analisarTextoCertidaoPdf({
      textoBruto:
        "CERTIDÃO POSITIVA COM EFEITOS DE NEGATIVA DE DÉBITOS RELATIVOS AOS TRIBUTOS FEDERAIS E À DÍVIDA ATIVA DA UNIÃO. CNPJ: 11.222.333/0001-81 VÁLIDA ATÉ 15/06/2027. Código de controle da certidão: ABCD.1234.EFGH.5678",
      sha256: "a".repeat(64),
      fileName: "cnd-federal.pdf",
      expectedCnpj: "11222333000181",
    });

    expect(res.status).toBe("regular");
    expect(res.situacaoLabel).toBe("Positiva com efeitos de negativa");
    expect(res.validUntilIso).toBe("2027-06-15");
    expect(res.certificateNumber).toBe("ABCD.1234.EFGH.5678");
    expect(res.cnpjConfere).toBe(true);
  });

  it("reconhece CRF/FGTS regular com faixa de validade e sinaliza CNPJ divergente", () => {
    const res = analisarTextoCertidaoPdf({
      textoBruto:
        "CERTIFICADO DE REGULARIDADE DO FGTS - CRF. ENCONTRA-SE EM SITUAÇÃO REGULAR. Inscrição: 99.888.777/0001-00 CNPJ: 99.888.777/0001-00. Validade: 01/12/2026 a 30/12/2026",
      sha256: "b".repeat(64),
      fileName: "crf-fgts.pdf",
      expectedCnpj: "11222333000181",
    });

    expect(res.status).toBe("regular");
    expect(res.validUntilIso).toBe("2026-12-30");
    expect(res.cnpjConfere).toBe(false);
  });
});


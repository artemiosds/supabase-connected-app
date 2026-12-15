import { describe, expect, it } from "vitest";
import {
  buildTermoRecebimentoText,
  conferirNfeComContrato,
  validarChaveAcessoNfe,
} from "./nfe-parser";
import { MANUAL_REDACAO_OFICIAL_REGRAS, MODELOS_REDACAO_OFICIAL } from "./redacao-oficial";

describe("integrações de redação oficial e conferência documental", () => {
  it("disponibiliza todos os modelos do Manual de Redação Oficial (3ª edição)", () => {
    expect(MODELOS_REDACAO_OFICIAL.length).toBeGreaterThanOrEqual(6);
    expect(MANUAL_REDACAO_OFICIAL_REGRAS).toContain("Respeitosamente,");
    expect(MANUAL_REDACAO_OFICIAL_REGRAS).toContain("Atenciosamente,");
  });

  it("gera termo provisório corretamente quando há item pendente", () => {
    const chave = validarChaveAcessoNfe("15261111222333000181550010000012341000012340");
    expect(chave.uf).toBe("PA");
    const conf = conferirNfeComContrato(
      {
        chaveAcesso: "15261111222333000181550010000012341000012340",
        modelo: "55",
        numero: "1234",
        serie: "1",
        dataEmissao: "2026-12-01",
        naturezaOperacao: "VENDA",
        emitente: {
          nome: "EMPRESA X",
          cnpj: "11222333000181",
          cpf: null,
          ie: null,
          municipio: null,
          uf: "PA",
        },
        destinatario: null,
        itens: [
          {
            numero: 1,
            codigoProduto: "1",
            ean: null,
            descricao: "MATERIAL HOSPITALAR",
            ncm: "90189099",
            cfop: "5102",
            unidade: "UN",
            quantidade: 2,
            valorUnitario: 50,
            valorTotal: 100,
          },
        ],
        valorProdutos: 100,
        valorFrete: 0,
        valorDesconto: 0,
        valorTotalNota: 100,
        informacoesComplementares: null,
      },
      { supplierCnpj: "11222333000181", itens: [] },
    );

    const texto = buildTermoRecebimentoText({
      tenantName: "Fundo Municipal de Saúde",
      tipo: "provisorio",
      contractNumber: "CT-99/2026",
      fiscalNome: "João Silva",
      nfe: {
        chaveAcesso: "15261111222333000181550010000012341000012340",
        modelo: "55",
        numero: "1234",
        serie: "1",
        dataEmissao: "2026-12-01",
        naturezaOperacao: "VENDA",
        emitente: {
          nome: "EMPRESA X",
          cnpj: "11222333000181",
          cpf: null,
          ie: null,
          municipio: null,
          uf: "PA",
        },
        destinatario: null,
        itens: [],
        valorProdutos: 100,
        valorFrete: 0,
        valorDesconto: 0,
        valorTotalNota: 100,
        informacoesComplementares: null,
      },
      conferencia: conf,
    });
    expect(texto).toContain("TERMO DE RECEBIMENTO PROVISÓRIO");
  });
});

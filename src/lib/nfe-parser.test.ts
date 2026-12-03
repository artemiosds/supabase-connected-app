import { describe, expect, it } from "vitest";
import {
  buildTermoRecebimentoText,
  conferirNfeComContrato,
  parseNfeXml,
  validarChaveAcessoNfe,
} from "./nfe-parser";

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe xmlns="http://www.portalfiscal.inf.br/nfe">
    <infNFe Id="NFe15261111222333000181550010000012341000012340" versao="4.00">
      <ide>
        <cUF>15</cUF>
        <natOp>VENDA DE MEDICAMENTOS</natOp>
        <mod>55</mod>
        <serie>1</serie>
        <nNF>1234</nNF>
        <dhEmi>2026-12-01T10:15:00-03:00</dhEmi>
      </ide>
      <emit>
        <CNPJ>11222333000181</CNPJ>
        <xNome>DISTRIBUIDORA SAUDE LTDA</xNome>
        <IE>150000000</IE>
        <enderEmit>
          <xMun>BELEM</xMun>
          <UF>PA</UF>
        </enderEmit>
      </emit>
      <dest>
        <CNPJ>00394544000185</CNPJ>
        <xNome>FUNDO MUNICIPAL DE SAUDE</xNome>
        <enderDest>
          <xMun>ORIXIMINA</xMun>
          <UF>PA</UF>
        </enderDest>
      </dest>
      <det nItem="1">
        <prod>
          <cProd>MED-001</cProd>
          <cEAN>7891234567890</cEAN>
          <xProd>DIPIRONA SODICA 500MG COMPRIMIDO</xProd>
          <NCM>30049099</NCM>
          <CFOP>5102</CFOP>
          <uCom>CX</uCom>
          <qCom>10.0000</qCom>
          <vUnCom>12.5000</vUnCom>
          <vProd>125.00</vProd>
        </prod>
      </det>
      <total>
        <ICMSTot>
          <vProd>125.00</vProd>
          <vFrete>0.00</vFrete>
          <vDesc>0.00</vDesc>
          <vNF>125.00</vNF>
        </ICMSTot>
      </total>
    </infNFe>
  </NFe>
</nfeProc>`;

describe("nfe-parser", () => {
  it("valida e decodifica chave de acesso de 44 dígitos com DV módulo 11", () => {
    const base43 = "1526111122233300018155001000001234100001234";
    // Calcula o DV válido via validarChaveAcessoNfe testando os 10 dígitos
    let validKey = "";
    for (let dv = 0; dv <= 9; dv += 1) {
      const candidate = `${base43}${dv}`;
      if (validarChaveAcessoNfe(candidate).valida) {
        validKey = candidate;
        break;
      }
    }
    expect(validKey).toHaveLength(44);

    const decoded = validarChaveAcessoNfe(validKey);
    expect(decoded.valida).toBe(true);
    expect(decoded.uf).toBe("PA");
    expect(decoded.anoMes).toBe("2026-11");
    expect(decoded.cnpjEmitente).toBe("11222333000181");
    expect(decoded.modelo).toBe("55");
    expect(decoded.numero).toBe("1234");

    const invalid = validarChaveAcessoNfe("123");
    expect(invalid.valida).toBe(false);
  });

  it("faz parse completo de XML NF-e 4.00 e confere conformidade com o contrato", () => {
    const nfe = parseNfeXml(SAMPLE_XML);
    expect(nfe.numero).toBe("1234");
    expect(nfe.emitente.nome).toBe("DISTRIBUIDORA SAUDE LTDA");
    expect(nfe.emitente.cnpj).toBe("11222333000181");
    expect(nfe.itens).toHaveLength(1);
    expect(nfe.valorTotalNota).toBe(125);

    const confOk = conferirNfeComContrato(nfe, {
      supplierCnpj: "11.222.333/0001-81",
      itens: [
        {
          itemId: "item-1",
          lineNumber: 1,
          description: "DIPIRONA SODICA 500MG COMPRIMIDO",
          unit: "CX",
          unitValue: 12.5,
          availableQuantity: 25,
        },
      ],
    });

    expect(confOk.cnpjConferido).toBe(true);
    expect(confOk.aprovadoAutomaticamente).toBe(true);
    expect(confOk.totalConformes).toBe(1);

    const termo = buildTermoRecebimentoText({
      tenantName: "Secretaria Municipal de Saúde",
      tipo: "definitivo",
      contractNumber: "CT-010/2026",
      ordemReferencia: "OF-005/2026",
      fiscalNome: "Maria Fiscal",
      nfe,
      conferencia: confOk,
    });
    expect(termo).toContain("TERMO DE RECEBIMENTO DEFINITIVO");
    expect(termo).toContain("Art. 140");
    expect(termo).toContain("DIPIRONA SODICA 500MG COMPRIMIDO");
  });

  it("detecta divergência de preço, excesso de saldo e CNPJ diferente", () => {
    const nfe = parseNfeXml(SAMPLE_XML);
    const confDivergente = conferirNfeComContrato(nfe, {
      supplierCnpj: "99.888.777/0001-66",
      itens: [
        {
          itemId: "item-1",
          lineNumber: 1,
          description: "DIPIRONA SODICA 500MG COMPRIMIDO",
          unit: "CX",
          unitValue: 10.0,
          availableQuantity: 5,
        },
      ],
    });

    expect(confDivergente.cnpjConferido).toBe(false);
    expect(confDivergente.aprovadoAutomaticamente).toBe(false);
    expect(confDivergente.linhas[0]?.status).toBe("divergencia_preco");
  });
});

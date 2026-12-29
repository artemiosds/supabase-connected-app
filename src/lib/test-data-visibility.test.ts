import { describe, expect, it } from "vitest";
import {
  hasExplicitTestMarker,
  hasTestMarkerPrefix,
  isTestContract,
  isTestGeneratedDocument,
  isTestProcess,
  isTestSupplier,
  isTestSupplierDocument,
  partitionTestData,
  testSupplierIdSet,
  visibleTestData,
} from "./test-data-visibility";

describe("hasExplicitTestMarker", () => {
  it("detecta TESTE FICTÍCIO com caixa e acentos normalizados", () => {
    expect(hasExplicitTestMarker("TESTE FICTÍCIO — Alfa Comércio")).toBe(true);
    expect(hasExplicitTestMarker("teste ficticio beta")).toBe(true);
    expect(hasExplicitTestMarker("Fornecedor Teste Fictício Gama LTDA")).toBe(true);
  });

  it("detecta TESTE como token ou prefixo com separador/dígito", () => {
    expect(hasExplicitTestMarker("TESTE-001")).toBe(true);
    expect(hasExplicitTestMarker("TESTE001")).toBe(true);
    expect(hasExplicitTestMarker("Contrato TESTE 12/2026")).toBe(true);
    expect(hasExplicitTestMarker("teste")).toBe(true);
  });

  it("não esconde por substring fraca dentro de palavra nem nome real", () => {
    expect(hasExplicitTestMarker("Atestado de capacidade técnica")).toBe(false);
    expect(hasExplicitTestMarker("Testemunha ocular")).toBe(false);
    expect(hasExplicitTestMarker("Protesto de título")).toBe(false);
    expect(hasExplicitTestMarker("Testes laboratoriais")).toBe(false);
    expect(hasExplicitTestMarker("Alfa Comércio de Medicamentos LTDA")).toBe(false);
    expect(hasExplicitTestMarker("")).toBe(false);
    expect(hasExplicitTestMarker(null)).toBe(false);
    expect(hasExplicitTestMarker(undefined)).toBe(false);
  });
});

describe("hasTestMarkerPrefix (texto descritivo longo)", () => {
  it("detecta marcador no início do objeto", () => {
    expect(hasTestMarkerPrefix("TESTE FICTÍCIO — aquisição de medicamentos")).toBe(true);
    expect(hasTestMarkerPrefix("Teste de apresentação do sistema")).toBe(true);
  });

  it("não esconde menção legítima no meio do objeto", () => {
    expect(hasTestMarkerPrefix("Aquisição de testes laboratoriais e teste de qualidade")).toBe(
      false,
    );
    expect(hasTestMarkerPrefix("Contratação de empresa para teste de software")).toBe(false);
  });
});

describe("predicados por entidade", () => {
  const fornecedores = [
    { id: "s1", legal_name: "TESTE FICTÍCIO — Alfa LTDA", trade_name: null },
    { id: "s2", legal_name: "Beta Medicamentos LTDA", trade_name: "Beta" },
    { id: "s3", legal_name: "Gama Distribuidora", trade_name: "TESTE-003" },
  ];
  const testSuppliers = testSupplierIdSet(fornecedores);

  it("fornecedor: razão social ou nome fantasia com marcador", () => {
    expect(isTestSupplier(fornecedores[0])).toBe(true);
    expect(isTestSupplier(fornecedores[1])).toBe(false);
    expect(isTestSupplier(fornecedores[2])).toBe(true);
    expect([...testSuppliers].sort()).toEqual(["s1", "s3"]);
  });

  it("contrato: número, objeto com prefixo ou fornecedor de teste", () => {
    expect(isTestContract({ number: "TESTE-001", object: "Material", supplier_id: "s2" })).toBe(
      true,
    );
    expect(
      isTestContract({
        number: "001/2026",
        object: "TESTE FICTÍCIO — material",
        supplier_id: "s2",
      }),
    ).toBe(true);
    expect(
      isTestContract(
        { number: "002/2026", object: "Material hospitalar", supplier_id: "s1" },
        testSuppliers,
      ),
    ).toBe(true);
    expect(
      isTestContract(
        { number: "003/2026", object: "Aquisição de testes laboratoriais", supplier_id: "s2" },
        testSuppliers,
      ),
    ).toBe(false);
  });

  it("processo, documento de fornecedor e documento gerado", () => {
    expect(isTestProcess({ number: "TESTE-001", title: "Compra" })).toBe(true);
    expect(isTestProcess({ number: "001/2026", title: "Compra de testes rápidos" })).toBe(false);
    expect(
      isTestSupplierDocument({ title: "Certidão federal", supplier_id: "s1" }, testSuppliers),
    ).toBe(true);
    expect(
      isTestSupplierDocument({ title: "Atestado sanitário", supplier_id: "s2" }, testSuppliers),
    ).toBe(false);
    expect(
      isTestGeneratedDocument(
        { title: "Minuta", contract_id: "c-teste" },
        { testContractIds: new Set(["c-teste"]) },
      ),
    ).toBe(true);
    expect(isTestGeneratedDocument({ title: "TESTE FICTÍCIO — minuta" })).toBe(true);
    expect(isTestGeneratedDocument({ title: "Atestado de visita técnica" })).toBe(false);
  });
});

describe("partitionTestData / visibleTestData", () => {
  const itens = [
    { id: "1", nome: "Real" },
    { id: "2", nome: "TESTE FICTÍCIO" },
    { id: "3", nome: "TESTE-003" },
  ];
  const isTest = (item: (typeof itens)[number]) => hasExplicitTestMarker(item.nome);

  it("separa sem apagar e conta os ocultos", () => {
    const particao = partitionTestData(itens, isTest);
    expect(particao.visible.map((i) => i.id)).toEqual(["1"]);
    expect(particao.testRecords.map((i) => i.id)).toEqual(["2", "3"]);
    expect(particao.hiddenCount).toBe(2);
  });

  it("desligado oculta; ligado mostra tudo de volta", () => {
    expect(visibleTestData(itens, false, isTest)).toHaveLength(1);
    expect(visibleTestData(itens, true, isTest)).toHaveLength(3);
  });
});

import { describe, expect, it } from "vitest";
import {
  avaliarConformidadeGeral,
  gerarTextoEstruturadoTermo,
  validarCadeiaFrio,
  validarValidadeMedicamento,
  type DadosTermoRecebimentoSaude,
  type ItemRecebimentoSaude,
} from "./health-receipt-term-helper";

describe("validarValidadeMedicamento", () => {
  it("aprova medicamento com validade superior a 12 meses sem alerta", () => {
    const res = validarValidadeMedicamento("2028-06-15", "2026-12-04", 12);
    expect(res.valido).toBe(true);
    expect(res.mesesRestantes).toBeGreaterThan(12);
    expect(res.alerta).toBeNull();
  });

  it("emite alerta de vida útil reduzida quando validade é inferior a 12 meses e reprova quando vencido", () => {
    const critico = validarValidadeMedicamento("2027-05-04", "2026-12-04", 12);
    expect(critico.valido).toBe(true);
    expect(critico.mesesRestantes).toBe(5);
    expect(critico.alerta).toContain("Vida útil reduzida");

    const vencido = validarValidadeMedicamento("2026-11-30", "2026-12-04", 12);
    expect(vencido.valido).toBe(false);
    expect(vencido.mesesRestantes).toBe(0);
    expect(vencido.alerta).toContain("vencido");

    const mesmoDia = validarValidadeMedicamento("2026-12-04", "2026-12-04", 12);
    expect(mesmoDia.valido).toBe(false);
  });
});

describe("validarCadeiaFrio", () => {
  it("aprova item refrigerado a +4°C e reprova a +12°C", () => {
    const ok = validarCadeiaFrio("refrigerado_2_a_8", 4);
    expect(ok.conforme).toBe(true);
    expect(ok.mensagem).toContain("+2°C a +8°C");

    const desvio = validarCadeiaFrio("refrigerado_2_a_8", 12);
    expect(desvio.conforme).toBe(false);
    expect(desvio.mensagem).toContain("Desvio térmico");
  });

  it("valida corretamente itens congelados e ambiente", () => {
    expect(validarCadeiaFrio("congelado", -18).conforme).toBe(true);
    expect(validarCadeiaFrio("congelado", -5).conforme).toBe(false);
    expect(validarCadeiaFrio("ambiente", 25).conforme).toBe(true);
    expect(validarCadeiaFrio("ambiente", 34).conforme).toBe(false);
  });
});

describe("avaliarConformidadeGeral", () => {
  it("identifica pendências de entrega parcial, cadeia de frio e especificação em lista mista", () => {
    const itens: ItemRecebimentoSaude[] = [
      {
        itemNumber: 1,
        description: "Amoxicilina 500mg Cápsula",
        unit: "cx",
        quantityOrdered: 100,
        quantityDelivered: 100,
        lotNumber: "L2026A",
        expirationDate: "2028-05-01",
        anvisaRegistration: "1001234560011",
        storageCondition: "ambiente",
        temperatureObserved: 24,
        conformsSpecification: true,
      },
      {
        itemNumber: 2,
        description: "Insulina Humana NPH 100UI/mL",
        unit: "frasco",
        quantityOrdered: 50,
        quantityDelivered: 40,
        lotNumber: "INS998",
        expirationDate: "2027-08-10",
        anvisaRegistration: "1029384750022",
        storageCondition: "refrigerado_2_a_8",
        temperatureObserved: 11.5,
        conformsSpecification: false,
        observations: "Caixa térmica chegou acima de 8°C",
      },
    ];

    const avaliacao = avaliarConformidadeGeral(itens);
    expect(avaliacao.totalItens).toBe(2);
    expect(avaliacao.itensConformes).toBe(1);
    expect(avaliacao.todosConformes).toBe(false);
    expect(avaliacao.pendencias).toHaveLength(3);
    expect(avaliacao.pendencias[0]).toContain("entrega parcial");
    expect(avaliacao.pendencias[1]).toContain("Desvio térmico");
    expect(avaliacao.pendencias[2]).toContain("reprovado na conferência");
  });
});

describe("gerarTextoEstruturadoTermo", () => {
  it("gera texto estruturado com Art. 140 da Lei 14.133/2021, FNS, lotes e atesto", () => {
    const dados: DadosTermoRecebimentoSaude = {
      termoType: "definitivo",
      termNumber: "TRD-2026/014",
      issueDate: "2026-12-04",
      contractNumber: "042/2026-FMS",
      processNumber: "2026.04.0112",
      supplyOrderNumber: "OF-2026/188",
      supplierName: "Distribuidora Norte Saúde Ltda",
      supplierCnpj: "12.345.678/0001-90",
      invoiceNumber: "NF-e 000.451.920",
      invoiceDate: "2026-12-03",
      invoiceTotalValue: 48500.75,
      healthUnitName: "Farmácia Central de Oriximiná",
      blockFns: "FarmaciaBasica",
      items: [
        {
          itemNumber: 1,
          description: "Insulina Glargina 100UI/mL",
          unit: "caneta",
          quantityOrdered: 200,
          quantityDelivered: 200,
          lotNumber: "GLA-2026-99",
          expirationDate: "2028-06-30",
          anvisaRegistration: "1130010450018",
          storageCondition: "refrigerado_2_a_8",
          temperatureObserved: 4.5,
          conformsSpecification: true,
        },
      ],
      fiscalName: "Maria Clara Souza",
      fiscalRegistration: "MAT-4481-PA",
      committeeMembers: [
        { name: "Dr. João Pedro Lima", role: "Farmacêutico CRF/PA 3190", registration: "MAT-1022" },
      ],
      conclusionText:
        "Bens conferidos física e sanitariamente em plena conformidade com o Termo de Referência.",
      isApproved: true,
    };

    const texto = gerarTextoEstruturadoTermo(dados);

    expect(texto).toContain("TERMO DE RECEBIMENTO DEFINITIVO (TRD)");
    expect(texto).toContain("TRD-2026/014");
    expect(texto).toContain("14.133/2021");
    expect(texto).toContain("Art. 140");
    expect(texto).toContain("FNS");
    expect(texto).toContain("Farmácia Central de Oriximiná");
    expect(texto).toContain("GLA-2026-99");
    expect(texto).toContain("1130010450018");
    expect(texto).toContain("Maria Clara Souza");
    expect(texto).toContain("Dr. João Pedro Lima");
    expect(texto).toContain("APROVADO / ATESTADO");
  });
});

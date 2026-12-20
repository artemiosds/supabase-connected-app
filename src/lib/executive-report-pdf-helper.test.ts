import { describe, expect, it } from "vitest";
import {
  buildExecutiveReportDocumentText,
  calcularMargemDispensa,
  formatBrl,
  formatPercent,
  type ExecutiveReportPayload,
} from "./executive-report-pdf-helper";

function criarPayloadBase(): ExecutiveReportPayload {
  return {
    tenantName: "Secretaria Municipal de Saúde de Porto Alegre",
    periodoRotulo: "Exercício 2026",
    generatedBy: "Dra. Ana Paula Souza",
    generatedAt: new Date(2026, 11, 2, 14, 30),
    kpis: {
      totalContratado: 1_250_000.5,
      totalConsumido: 500_000.25,
      saldoRestante: 750_000.25,
      percentualConsumo: 40.0,
      totalContratos: 8,
      contratosVigentes: 6,
    },
    governanca: {
      aderenciaPcaPercent: 75.5,
      totalDemandasPca: 20,
      demandasConvertidas: 15,
      limiteDispensaObras: 125_451.15,
      consumoDispensaObras: 25_000,
      limiteDispensaCompras: 62_725.58,
      consumoDispensaCompras: 31_362.79,
    },
    topFornecedores: [
      { name: "DISTRIBUIDORA MEDICA SUL LTDA", total: 600_000, percentual: 48.0 },
      { name: "FARMACIA CENTRAL HOSPITALAR", total: 350_000, percentual: 28.0 },
      { name: "LAB DIAGNOSTICOS SA", total: 150_000, percentual: 12.0 },
      { name: "EQUIPAMENTOS CLINICOS BR", total: 100_000, percentual: 8.0 },
      { name: "INSUMOS HOSPITALARES LTDA", total: 50_000.5, percentual: 4.0 },
      { name: "FORNECEDOR EXTRA IGNORADO NO TOP 5", total: 10_000, percentual: 0.8 },
    ],
    contratos: [
      {
        numero: "CT-001/2026",
        tipo: "Contrato",
        fornecedor: "DISTRIBUIDORA MEDICA SUL LTDA",
        objeto: "Aquisição de medicamentos básicos",
        total: 600_000,
        consumido: 300_000,
        saldo: 300_000,
        percentual: 50.0,
        status: "vigente",
        vigenciaFim: "2026-12-31",
      },
      {
        numero: "ARP-014/2026",
        tipo: "ARP",
        fornecedor: "FARMACIA CENTRAL HOSPITALAR",
        objeto: "Registro de preços de insumos",
        total: 350_000,
        consumido: 140_000,
        saldo: 210_000,
        percentual: 40.0,
        status: "vigente",
      },
    ],
  };
}

describe("executive-report-pdf-helper", () => {
  it("gera todas as 6 seções obrigatórias no documento formal", () => {
    const texto = buildExecutiveReportDocumentText(criarPayloadBase());

    expect(texto).toContain("1. IDENTIFICAÇÃO E PERÍODO");
    expect(texto).toContain("Secretaria Municipal de Saúde de Porto Alegre");
    expect(texto).toContain("Exercício 2026");
    expect(texto).toContain("Dra. Ana Paula Souza");

    expect(texto).toContain("2. PAINEL CONSOLIDADO DE EXECUÇÃO FINANCEIRA (KPIs)");
    expect(texto).toContain("Total Contratado: R$ 1.250.000,50");
    expect(texto).toContain("Executado via Ordens de Fornecimento: R$ 500.000,25");
    expect(texto).toContain("Saldo a Executar: R$ 750.000,25");
    expect(texto).toContain("Taxa de execução das OFs: 40,0%");
    expect(texto).toContain("Instrumentos Monitorados: 8 (6 vigentes)");

    expect(texto).toContain("3. CONFORMIDADE LEGAL & GOVERNANÇA (LEI 14.133/2021 & PCA)");
    expect(texto).toContain("75,5% de demandas cumpridas (15 de 20)");
    expect(texto).toContain("Obras e Serviços de Engenharia (art. 75, I)");
    expect(texto).toContain("Compras e Serviços Gerais (art. 75, II)");

    expect(texto).toContain("4. TOP FORNECEDORES (CONCENTRAÇÃO DE MERCADO)");
    expect(texto).toContain("1. DISTRIBUIDORA MEDICA SUL LTDA — R$ 600.000,00 (48,0%)");
    expect(texto).not.toContain("FORNECEDOR EXTRA IGNORADO NO TOP 5");

    expect(texto).toContain("5. DEMONSTRATIVO SINTÉTICO DOS INSTRUMENTOS CONTRATUAIS");
    expect(texto).toContain("1 | CT-001/2026 | Contrato | DISTRIBUIDORA MEDICA SUL LTDA");
    expect(texto).toContain("2 | ARP-014/2026 | ARP | FARMACIA CENTRAL HOSPITALAR");

    expect(texto).toContain("6. DESPACHO DE ENCERRAMENTO E ASSINATURA");
    expect(texto).toContain("Gestor / Fiscal de Contratos");
    expect(texto).toContain("Ordenador de Despesas / Secretário(a) Municipal");
  });

  it("formata corretamente valores monetários grandes, zero, fracionados e nulos sem NBSP", () => {
    expect(formatBrl(0)).toBe("R$ 0,00");
    expect(formatBrl(0.05)).toBe("R$ 0,05");
    expect(formatBrl(12_345_678.9)).toBe("R$ 12.345.678,90");
    expect(formatBrl(null)).toBe("R$ 0,00");
    expect(formatBrl(Number.NaN)).toBe("R$ 0,00");
    expect(formatBrl(1000)).not.toContain("\u00a0");

    expect(formatPercent(0)).toBe("0,0%");
    expect(formatPercent(33.34)).toBe("33,3%");
    expect(formatPercent(undefined)).toBe("0,0%");
  });

  it("trata listas vazias de fornecedores e contratos com mensagens amigáveis sem quebrar", () => {
    const payload = criarPayloadBase();
    payload.topFornecedores = [];
    payload.contratos = [];

    const texto = buildExecutiveReportDocumentText(payload);

    expect(texto).toContain(
      "Nenhum fornecedor com contratos vinculados foi registrado no período avaliado.",
    );
    expect(texto).toContain(
      "Nenhum contrato ou ata de registro de preços localizado para o período selecionado.",
    );
  });

  it("calcula corretamente margens de dispensa de licitação e percentuais de consumo", () => {
    const compras = calcularMargemDispensa(31_362.79, 62_725.58);
    expect(compras.consumido).toBe(31_362.79);
    expect(compras.limite).toBe(62_725.58);
    expect(compras.percentual).toBe(50);
    expect(compras.margemRestante).toBe(31_362.79);

    const excedido = calcularMargemDispensa(80_000, 62_725.58);
    expect(excedido.percentual).toBe(127.5);
    expect(excedido.margemRestante).toBe(0);

    const semLimite = calcularMargemDispensa(1000, 0);
    expect(semLimite.percentual).toBe(0);
    expect(semLimite.margemRestante).toBe(0);
  });
});

it("usa governança verificada e anexo estratégico sem afirmar limites não apurados", () => {
  const texto = buildExecutiveReportDocumentText({
    ...criarPayloadBase(),
    governanceNotes: ["Consulta de governança indisponível."],
    strategicSummary: ["Saldo contratual: 2 itens críticos."],
  });
  expect(texto).toContain("Consulta de governança indisponível.");
  expect(texto).toContain("ANEXO — INTELIGÊNCIA GERENCIAL");
  expect(texto).toContain("Saldo contratual: 2 itens críticos.");
  expect(texto).not.toContain("Limites de Dispensa de Licitação");
});

import { describe, expect, it } from "vitest";
import {
  classificarRiscoGestao,
  consolidarRadarGestor,
  gerarDiagnosticoExecutivo,
} from "./manager-radar-helper";

describe("manager-radar-helper", () => {
  describe("classificarRiscoGestao", () => {
    it("classifica como 'critico' quando há contrato vencido", () => {
      expect(
        classificarRiscoGestao({
          contratosVencidos: 1,
          contratos30Dias: 0,
          cumpreLimiteSiops: true,
          processosParados: 0,
        }),
      ).toBe("critico");
    });

    it("classifica como 'critico' quando SIOPS não cumpre o mínimo constitucional de 15%", () => {
      expect(
        classificarRiscoGestao({
          contratosVencidos: 0,
          contratos30Dias: 0,
          cumpreLimiteSiops: false,
          processosParados: 0,
        }),
      ).toBe("critico");
    });

    it("classifica como 'critico' quando há 5 ou mais processos parados", () => {
      expect(
        classificarRiscoGestao({
          contratosVencidos: 0,
          contratos30Dias: 0,
          cumpreLimiteSiops: true,
          processosParados: 5,
        }),
      ).toBe("critico");
    });

    it("classifica como 'alerta' quando há contratos a vencer em até 30 dias ou processos parados", () => {
      expect(
        classificarRiscoGestao({
          contratosVencidos: 0,
          contratos30Dias: 2,
          cumpreLimiteSiops: true,
          processosParados: 0,
        }),
      ).toBe("alerta");

      expect(
        classificarRiscoGestao({
          contratosVencidos: 0,
          contratos30Dias: 0,
          cumpreLimiteSiops: true,
          processosParados: 2,
        }),
      ).toBe("alerta");
    });

    it("classifica como 'estavel' quando contratos estão em dia e SIOPS cumpre meta", () => {
      expect(
        classificarRiscoGestao({
          contratosVencidos: 0,
          contratos30Dias: 0,
          cumpreLimiteSiops: true,
          processosParados: 0,
        }),
      ).toBe("estavel");
    });
  });

  describe("consolidarRadarGestor", () => {
    it("não atesta conformidade do SIOPS com referências ilustrativas", () => {
      const resumo = consolidarRadarGestor({
        tenant: {
          id: "t-orx",
          trade_name: "Secretaria Municipal de Saúde de Oriximiná",
          ibge_code: "1505304",
        },
        contratos: [],
        processosParadosTotal: 0,
        dataBaseISO: "2026-06-01",
      });

      expect(resumo.saude.codIbge).toBe("1505304");
      expect(resumo.saude.siops.cumpreLimite).toBe(true);
      expect(resumo.saude.siops.percentualAplicado).toBe(19.5);
      expect(resumo.saude.totalFns).toBe(32450000);
      expect(resumo.riscoGeral).toBe("alerta");
      expect(resumo.diagnosticoExecutivo).toContain("não homologados");
      expect(resumo.diagnosticoExecutivo).not.toContain("19,5%");
    });

    it("distribui corretamente contratos vigentes em vencidos, dias30, dias60 e emDia e soma valores", () => {
      const resumo = consolidarRadarGestor({
        tenant: { ibge_code: "1505304", trade_name: "FMS Oriximiná" },
        dataBaseISO: "2026-06-01",
        contratos: [
          { id: "c1", status: "vigente", end_date: "2026-05-20", total_value: 100000 }, // vencido (-12d)
          { id: "c2", status: "vigente", end_date: "2026-06-20", total_value: 50000 }, // 30 dias (+19d)
          { id: "c3", status: "vigente", end_date: "2026-07-15", total_value: 80000 }, // 60 dias (+44d)
          { id: "c4", status: "vigente", end_date: "2027-01-10", total_value: 200000 }, // emDia (+223d)
          { id: "c5", status: "encerrado", end_date: "2026-05-01", total_value: 999999 }, // ignorado (não vigente)
          { id: "c6", status: "vigente", end_date: "2026-06-15", total_value: null }, // 30 dias sem valor
        ],
        processosParadosTotal: 1,
      });

      expect(resumo.contratos.totalVigentes).toBe(5);
      expect(resumo.contratos.valorTotalVigente).toBe(430000);
      expect(resumo.contratos.vencidos).toEqual({ nivel: "vencido", total: 1, valorTotal: 100000 });
      expect(resumo.contratos.dias30).toEqual({ nivel: "30", total: 2, valorTotal: 50000 });
      expect(resumo.contratos.dias60).toEqual({ nivel: "60", total: 1, valorTotal: 80000 });
      expect(resumo.contratos.emDia).toEqual({ nivel: "ok", total: 1, valorTotal: 200000 });
      expect(resumo.contratos.totalEmRiscoImediato).toBe(3);
      expect(resumo.riscoGeral).toBe("critico");
      expect(resumo.diagnosticoExecutivo).toContain("contrato(s) vencido(s)");
      expect(resumo.diagnosticoExecutivo).toContain("14.133/2021");
    });

    it("não atribui município fictício a tenant sem IBGE", () => {
      const resumo = consolidarRadarGestor({
        tenant: null,
        contratos: null,
      });

      expect(resumo.saude.codIbge).toBe("");
      expect(resumo.contratos.totalVigentes).toBe(0);
      expect(resumo.contratos.valorTotalVigente).toBe(0);
      expect(resumo.contratos.totalEmRiscoImediato).toBe(0);
      expect(resumo.processosParadosTotal).toBe(0);
      expect(resumo.riscoGeral).toBe("alerta");
    });
  });

  it("não apresenta processos indisponíveis como zero", () => {
    const resumo = consolidarRadarGestor({ processosParadosTotal: null });
    expect(resumo.processosParadosTotal).toBeNull();
    expect(resumo.riscoGeral).toBe("alerta");
    expect(resumo.diagnosticoExecutivo).toContain("indicadores de processos indisponíveis");
  });

  describe("gerarDiagnosticoExecutivo", () => {
    it("gera texto coerente para cenário de alerta com referência à EC 29 e prazos", () => {
      const texto = gerarDiagnosticoExecutivo({
        risco: "alerta",
        contratosVencidos: 0,
        contratos30: 2,
        cumpreSiops: true,
        percentualSiops: 19.5,
        processosParados: 1,
      });

      expect(texto).toContain("2 contrato(s) vencendo em até 30 dias");
      expect(texto).toContain("14.133/2021");
      expect(texto).toContain("19,5%");
      expect(texto).toContain("15,0%");
    });
  });
});

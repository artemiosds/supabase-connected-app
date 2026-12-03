import { describe, expect, it } from "vitest";
import { obterDadosInteligenciaSaude } from "./public-health-intelligence";

describe("public-health-intelligence", () => {
  it("retorna parâmetros de referência do FMS de Oriximiná (IBGE 1505304) com SIOPS acima de 15% e blocos FNS íntegros", () => {
    const dados = obterDadosInteligenciaSaude({
      codIbge: "1505304",
      municipio: "Oriximiná",
      uf: "PA",
      exercicio: 2026,
    });

    expect(dados.codIbge).toBe("1505304");
    expect(dados.municipio).toBe("Oriximiná");
    expect(dados.uf).toBe("PA");
    expect(dados.totalFns).toBe(32450000);
    expect(dados.siops.metaConstitucional).toBe(15);
    expect(dados.siops.percentualAplicado).toBeGreaterThan(15);
    expect(dados.siops.cumpreLimite).toBe(true);
    expect(dados.siops.saldoDiferencaLimite).toBeGreaterThan(0);

    const somaBlocos = dados.blocosFns.reduce((acc, item) => acc + item.valorEstimadoExercicio, 0);
    const somaPercentuais = dados.blocosFns.reduce((acc, item) => acc + item.percentual, 0);
    expect(somaBlocos).toBe(dados.totalFns);
    expect(somaPercentuais).toBe(100);
  });

  it("aplica fallback consistente para outro município arbitrário e normaliza IBGE/UF", () => {
    const dados = obterDadosInteligenciaSaude({
      codIbge: "15.014-02",
      municipio: "Belém",
      uf: "pa",
      exercicio: 2025,
    });

    expect(dados.codIbge).toBe("1501402");
    expect(dados.municipio).toBe("Belém");
    expect(dados.uf).toBe("PA");
    expect(dados.exercicio).toBe(2025);
    expect(dados.totalFns).toBe(25000000);
    expect(dados.siops.percentualAplicado).toBe(17);
    expect(dados.siops.cumpreLimite).toBe(true);
    expect(dados.siops.saldoDiferencaLimite).toBe(1800000);
  });

  it("garante cumpreLimite consistente com a regra constitucional de 15%", () => {
    const padrao = obterDadosInteligenciaSaude({});
    expect(padrao.codIbge).toBe("1505304");
    expect(padrao.siops.cumpreLimite).toBe(
      padrao.siops.percentualAplicado >= padrao.siops.metaConstitucional,
    );
  });
});

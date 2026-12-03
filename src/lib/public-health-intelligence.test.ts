import { describe, expect, it } from "vitest";
import {
  buildParecerTecnicoSaudeDocumentText,
  gerarMinutaFundamentacaoSaude14133,
  obterDadosInteligenciaSaude,
} from "./public-health-intelligence";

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

  it("gera o texto do parecer técnico com menção à Lei 14.133/2021, EC 29 e blocos FNS", () => {
    const dados = obterDadosInteligenciaSaude({
      codIbge: "1505304",
      municipio: "Oriximiná",
      uf: "PA",
    });
    const doc = buildParecerTecnicoSaudeDocumentText(dados, {
      secretariaNome: "Secretaria Municipal de Saúde de Oriximiná",
      responsavelNome: "Gestor FMS",
      cargo: "Secretário Municipal de Saúde",
    });

    expect(doc).toContain("PARECER TÉCNICO");
    expect(doc).toContain("14.133/2021");
    expect(doc).toContain("EC Nº 29/2000");
    expect(doc).toContain("ORIXIMINÁ");
    expect(doc).toContain("1505304");
    expect(doc).toContain("Atenção Primária à Saúde");
    expect(doc).toContain("Gestor FMS");
  });

  it("gera minuta sucinta para ETP/TR com base na Lei 14.133/2021", () => {
    const dados = obterDadosInteligenciaSaude({
      codIbge: "1505304",
      municipio: "Oriximiná",
      uf: "PA",
    });
    const minuta = gerarMinutaFundamentacaoSaude14133(dados);

    expect(minuta).toContain("ADEQUAÇÃO ORÇAMENTÁRIA");
    expect(minuta).toContain("LEI 14.133/2021");
    expect(minuta).toContain("Oriximiná/PA");
    expect(minuta).toContain("15,0%");
  });
});

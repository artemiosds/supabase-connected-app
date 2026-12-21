import { describe, expect, it } from "vitest";
import {
  buildParecerTecnicoSaudeDocumentText,
  calcularImpactoContratacaoSaude,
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
    expect(padrao.codIbge).toBe("");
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
    expect(doc).toContain("RASCUNHO");
    expect(doc).toContain("SIMULAÇÃO");
    expect(doc).not.toContain("Atesta-se");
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
    expect(minuta).toContain("NÃO ATESTA");
    expect(minuta).toContain("LEI 14.133/2021");
    expect(minuta).toContain("Oriximiná/PA");
    expect(minuta).toContain("15,0%");
  });

  it("recalcula SIOPS, FNS e marca origem 'informado' quando valores homologados são fornecidos", () => {
    const dados = obterDadosInteligenciaSaude({
      codIbge: "1505304",
      municipio: "Oriximiná",
      uf: "PA",
      exercicio: 2026,
      receitaImpostosTransferencias: 100000000,
      despesaAspsPropria: 14000000,
      totalFns: 40000000,
      bimestreReferencia: "5º Bimestre/2026",
    });

    expect(dados.origemDados).toBe("informado");
    expect(dados.bimestreReferencia).toBe("5º Bimestre/2026");
    expect(dados.siops.percentualAplicado).toBe(14);
    expect(dados.siops.cumpreLimite).toBe(false);
    expect(dados.siops.saldoDiferencaLimite).toBe(-1000000);
    expect(dados.totalFns).toBe(40000000);
    expect(dados.blocosFns[0]?.valorEstimadoExercicio).toBe(20800000);
  });

  it("mantém origem de referência quando apenas parte dos valores é informada", () => {
    const dados = obterDadosInteligenciaSaude({ receitaImpostosTransferencias: 100000000 });
    expect(dados.origemDados).toBe("referencia");
  });

  it("calcula impacto orçamentário da contratação e inclui no parecer e minuta 14.133", () => {
    const dados = obterDadosInteligenciaSaude({
      codIbge: "1505304",
      municipio: "Oriximiná",
      uf: "PA",
      receitaImpostosTransferencias: 100000000,
      despesaAspsPropria: 18000000,
      totalFns: 30000000,
    });

    const impacto = calcularImpactoContratacaoSaude(dados, 1500000);
    expect(impacto).not.toBeNull();
    expect(impacto?.percentualSobreFns).toBe(5);
    expect(impacto?.novoPercentualSiops).toBe(19.5);
    expect(impacto?.ganhoPontosPercentuais).toBe(1.5);

    const parecer = buildParecerTecnicoSaudeDocumentText(dados, {
      valorContratacao: 1500000,
      objetoContratacao: "Aquisição de medicamentos hospitalares",
    });
    expect(parecer).toContain("ANÁLISE DE IMPACTO ORÇAMENTÁRIO");
    expect(parecer).toContain("Aquisição de medicamentos hospitalares");
    expect(parecer).toContain("19,50%");

    const minuta = gerarMinutaFundamentacaoSaude14133(dados, {
      valorContratacao: 1500000,
      objetoContratacao: "Aquisição de medicamentos hospitalares",
    });
    expect(minuta).toContain("Impacto orçamentário estimado da contratação");
    expect(minuta).toContain("19,50%");
  });
});

import { describe, expect, it } from "vitest";
import {
  calcularParametrosEstatisticos,
  calcularQuartisEstatisticos,
  sanearCestaPrecos,
  type AmostraPrecoEntrada,
} from "./price-statistical-cleansing-helper";

function criarAmostras(precos: number[]): AmostraPrecoEntrada[] {
  return precos.map((precoUnitario, index) => ({
    id: `a-${index + 1}`,
    identificadorFonte: `Fonte ${index + 1}`,
    tipoFonte: "painel_precos",
    precoUnitario,
  }));
}

describe("price-statistical-cleansing-helper", () => {
  it("mantém todas as amostras válidas em cesta homogênea com CV < 25%", () => {
    const res = sanearCestaPrecos(criarAmostras([100, 102, 105, 98]));

    expect(res.estatisticasBrutas.quantidadeTotal).toBe(4);
    expect(res.estatisticasBrutas.coeficienteVariacao).toBeLessThan(25);
    expect(res.estatisticasBrutas.dispersaoElevada).toBe(false);
    expect(res.quantidadeOutliers).toBe(0);
    expect(res.amostrasValidas).toHaveLength(4);
    expect(res.amostrasClassificadas.every((a) => a.status === "valida")).toBe(true);
    expect(res.fundamentacaoLegalResumida).toContain("14.133/2021");
  });

  it("expurga outlier superior exorbitante e recalcula média e mediana saneadas", () => {
    const res = sanearCestaPrecos(criarAmostras([10, 11, 10.5, 12, 95]));

    expect(res.estatisticasBrutas.dispersaoElevada).toBe(true);
    expect(res.quantidadeOutliers).toBe(1);

    const outlier = res.amostrasClassificadas.find((a) => a.precoUnitario === 95);
    expect(outlier?.status).toBe("outlier_superior");
    expect(outlier?.justificativaSugerida).toContain("Preço excessivamente elevado");
    expect(outlier?.justificativaSugerida).toContain("IN SEGES/ME nº 65/2021");

    expect(res.amostrasValidas).toHaveLength(4);
    expect(res.precoReferenciaSugerido.media).toBe(10.875);
    expect(res.precoReferenciaSugerido.mediana).toBe(10.75);
    expect(res.precoReferenciaSugerido.menor).toBe(10);
  });

  it("expurga outlier inferior discrepante/inexequível", () => {
    const res = sanearCestaPrecos(criarAmostras([0.5, 50, 52, 48, 55]));

    expect(res.quantidadeOutliers).toBe(1);
    const outlier = res.amostrasClassificadas.find((a) => a.precoUnitario === 0.5);
    expect(outlier?.status).toBe("outlier_inferior");
    expect(outlier?.justificativaSugerida).toContain("Preço inexequível");
    expect(res.amostrasValidas).toHaveLength(4);
    expect(res.estatisticasSaneadas.menor).toBe(48);
  });

  it("lida com amostra pequena (< 3 amostras) sem divisão por zero e mantendo dispersaoElevada false", () => {
    const dois = sanearCestaPrecos(criarAmostras([10, 50]));
    expect(dois.estatisticasBrutas.quantidadeTotal).toBe(2);
    expect(dois.estatisticasBrutas.dispersaoElevada).toBe(false);
    expect(dois.quantidadeOutliers).toBe(0);
    expect(dois.amostrasValidas).toHaveLength(2);

    const um = calcularParametrosEstatisticos([42]);
    expect(um.quantidadeTotal).toBe(1);
    expect(um.media).toBe(42);
    expect(um.mediana).toBe(42);
    expect(um.desvioPadrao).toBe(0);
    expect(um.dispersaoElevada).toBe(false);

    expect(calcularQuartisEstatisticos([42])).toEqual({ q1: 42, q3: 42 });
  });

  it("retorna estrutura segura com zeros e nulos para lista vazia", () => {
    const vazio = sanearCestaPrecos([]);

    expect(vazio.estatisticasBrutas.quantidadeTotal).toBe(0);
    expect(vazio.estatisticasBrutas.media).toBeNull();
    expect(vazio.estatisticasBrutas.mediana).toBeNull();
    expect(vazio.estatisticasBrutas.coeficienteVariacao).toBeNull();
    expect(vazio.estatisticasBrutas.dispersaoElevada).toBe(false);
    expect(vazio.quantidadeOutliers).toBe(0);
    expect(vazio.amostrasValidas).toEqual([]);
    expect(vazio.precoReferenciaSugerido).toEqual({
      mediana: null,
      media: null,
      menor: null,
    });
  });
});

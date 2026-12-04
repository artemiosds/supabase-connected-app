export type StatusAmostraPreco = "valida" | "outlier_inferior" | "outlier_superior";

export interface AmostraPrecoEntrada {
  id: string;
  identificadorFonte: string;
  tipoFonte?: string | undefined;
  precoUnitario: number;
}

export interface AmostraPrecoClassificada extends AmostraPrecoEntrada {
  status: StatusAmostraPreco;
  justificativaSugerida?: string | undefined;
}

export interface ParametrosEstatisticosCesta {
  quantidadeTotal: number;
  menor: number | null;
  maior: number | null;
  media: number | null;
  mediana: number | null;
  desvioPadrao: number | null;
  coeficienteVariacao: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
  limiteInferior: number | null;
  limiteSuperior: number | null;
  dispersaoElevada: boolean;
}

export interface ResultadoSaneamentoPrecos {
  estatisticasBrutas: ParametrosEstatisticosCesta;
  amostrasClassificadas: AmostraPrecoClassificada[];
  quantidadeOutliers: number;
  amostrasValidas: AmostraPrecoClassificada[];
  estatisticasSaneadas: ParametrosEstatisticosCesta;
  precoReferenciaSugerido: {
    mediana: number | null;
    media: number | null;
    menor: number | null;
  };
  fundamentacaoLegalResumida: string;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function formatBrl(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function linearInterpolatedPercentile(valoresOrdenados: number[], percentile: number): number {
  if (valoresOrdenados.length === 0) return 0;
  if (valoresOrdenados.length === 1) return valoresOrdenados[0]!;
  const pos = (valoresOrdenados.length - 1) * percentile;
  const lowerIdx = Math.floor(pos);
  const upperIdx = Math.ceil(pos);
  if (lowerIdx === upperIdx) {
    return valoresOrdenados[lowerIdx]!;
  }
  const weight = pos - lowerIdx;
  const lower = valoresOrdenados[lowerIdx]!;
  const upper = valoresOrdenados[upperIdx]!;
  return lower + (upper - lower) * weight;
}

/**
 * Calcula o primeiro quartil (Q1 - 25%) e o terceiro quartil (Q3 - 75%)
 * utilizando interpolação linear padrão sobre valores já ordenados.
 */
export function calcularQuartisEstatisticos(valoresOrdenados: number[]): {
  q1: number;
  q3: number;
} {
  if (valoresOrdenados.length === 0) {
    return { q1: 0, q3: 0 };
  }
  const sorted = [...valoresOrdenados].sort((a, b) => a - b);
  return {
    q1: round4(linearInterpolatedPercentile(sorted, 0.25)),
    q3: round4(linearInterpolatedPercentile(sorted, 0.75)),
  };
}

/**
 * Calcula os parâmetros estatísticos descritivos e os limites interquartis (IQR)
 * de uma amostra de preços unitários positivos.
 */
export function calcularParametrosEstatisticos(precos: number[]): ParametrosEstatisticosCesta {
  const validos = precos.filter((p) => Number.isFinite(p) && p > 0);
  const n = validos.length;

  if (n === 0) {
    return {
      quantidadeTotal: 0,
      menor: null,
      maior: null,
      media: null,
      mediana: null,
      desvioPadrao: null,
      coeficienteVariacao: null,
      q1: null,
      q3: null,
      iqr: null,
      limiteInferior: null,
      limiteSuperior: null,
      dispersaoElevada: false,
    };
  }

  const ordenados = [...validos].sort((a, b) => a - b);
  const menor = ordenados[0]!;
  const maior = ordenados[n - 1]!;
  const soma = ordenados.reduce((acc, v) => acc + v, 0);
  const media = round4(soma / n);

  const mediana =
    n % 2 === 1
      ? ordenados[Math.floor(n / 2)]!
      : round4((ordenados[n / 2 - 1]! + ordenados[n / 2]!) / 2);

  let desvioPadrao = 0;
  if (n >= 2) {
    const somaQuadrados = ordenados.reduce((acc, v) => acc + (v - media) ** 2, 0);
    desvioPadrao = round4(Math.sqrt(somaQuadrados / (n - 1)));
  }

  const coeficienteVariacao = media > 0 ? round2((desvioPadrao / media) * 100) : 0;

  const { q1, q3 } = calcularQuartisEstatisticos(ordenados);
  const iqr = round4(q3 - q1);
  const limiteInferior = round4(Math.max(0, q1 - 1.5 * iqr));
  const limiteSuperior = round4(q3 + 1.5 * iqr);
  const dispersaoElevada = n >= 3 && coeficienteVariacao > 25;

  return {
    quantidadeTotal: n,
    menor,
    maior,
    media,
    mediana,
    desvioPadrao,
    coeficienteVariacao,
    q1,
    q3,
    iqr,
    limiteInferior,
    limiteSuperior,
    dispersaoElevada,
  };
}

/**
 * Executa o saneamento estatístico de uma cesta de preços públicos usando o
 * Método da Amplitude Interquartil (IQR), classificando outliers inferiores e
 * superiores com justificativa legal para a Lei nº 14.133/2021 e IN SEGES/ME nº 65/2021.
 */
export function sanearCestaPrecos(amostras: AmostraPrecoEntrada[]): ResultadoSaneamentoPrecos {
  const amostrasComPrecoValido = amostras.filter(
    (a) => Number.isFinite(a.precoUnitario) && a.precoUnitario > 0,
  );
  const precosBrutos = amostrasComPrecoValido.map((a) => a.precoUnitario);
  const estatisticasBrutas = calcularParametrosEstatisticos(precosBrutos);

  const aplicarCorteIqr =
    estatisticasBrutas.quantidadeTotal >= 3 &&
    estatisticasBrutas.limiteInferior !== null &&
    estatisticasBrutas.limiteSuperior !== null &&
    estatisticasBrutas.iqr !== null &&
    estatisticasBrutas.iqr > 0;

  const amostrasClassificadas: AmostraPrecoClassificada[] = amostrasComPrecoValido.map(
    (amostra) => {
      if (!aplicarCorteIqr) {
        return { ...amostra, status: "valida" };
      }

      const limInf = estatisticasBrutas.limiteInferior!;
      const limSup = estatisticasBrutas.limiteSuperior!;

      if (amostra.precoUnitario < limInf) {
        return {
          ...amostra,
          status: "outlier_inferior",
          justificativaSugerida: `Preço inexequível (abaixo do limite estatístico de ${formatBrl(limInf)}). Expurgo recomendado conforme Art. 23, § 1º da Lei nº 14.133/2021 e Art. 6º da IN SEGES/ME nº 65/2021.`,
        };
      }

      if (amostra.precoUnitario > limSup) {
        return {
          ...amostra,
          status: "outlier_superior",
          justificativaSugerida: `Preço excessivamente elevado frente à amostra (acima de ${formatBrl(limSup)}). Expurgo recomendado conforme Art. 23, § 1º da Lei nº 14.133/2021 e Art. 6º da IN SEGES/ME nº 65/2021.`,
        };
      }

      return { ...amostra, status: "valida" };
    },
  );

  const amostrasValidas = amostrasClassificadas.filter((a) => a.status === "valida");
  const quantidadeOutliers = amostrasClassificadas.length - amostrasValidas.length;

  const estatisticasSaneadas = calcularParametrosEstatisticos(
    amostrasValidas.map((a) => a.precoUnitario),
  );

  const cvBruto =
    estatisticasBrutas.coeficienteVariacao !== null
      ? `${estatisticasBrutas.coeficienteVariacao.toFixed(2).replace(".", ",")}%`
      : "0,00%";
  const cvSaneado =
    estatisticasSaneadas.coeficienteVariacao !== null
      ? `${estatisticasSaneadas.coeficienteVariacao.toFixed(2).replace(".", ",")}%`
      : "0,00%";

  const fundamentacaoLegalResumida =
    quantidadeOutliers > 0
      ? `Cesta saneada com base no Art. 23, § 1º da Lei nº 14.133/2021 c/c Arts. 3º e 6º da IN SEGES/ME nº 65/2021. Foram expurgadas ${quantidadeOutliers} amostra(s) discrepante(s) pelo método da Amplitude Interquartil (IQR), reduzindo o Coeficiente de Variação de ${cvBruto} para ${cvSaneado}.`
      : `Cesta homogênea analisada conforme o Art. 23, § 1º da Lei nº 14.133/2021 e Arts. 3º e 6º da IN SEGES/ME nº 65/2021, sem identificação de outliers interquartis (CV de ${cvBruto}).`;

  return {
    estatisticasBrutas,
    amostrasClassificadas,
    quantidadeOutliers,
    amostrasValidas,
    estatisticasSaneadas,
    precoReferenciaSugerido: {
      mediana: estatisticasSaneadas.mediana,
      media: estatisticasSaneadas.media,
      menor: estatisticasSaneadas.menor,
    },
    fundamentacaoLegalResumida,
  };
}

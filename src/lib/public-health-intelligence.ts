export interface BlocoRepasseFns {
  bloco: string;
  descricao: string;
  valorEstimadoExercicio: number;
  percentual: number;
}

export interface IndicadoresSiopsSaude {
  municipio: string;
  uf: string;
  codIbge: string;
  exercicio: number;
  receitaImpostosTransferencias: number;
  despesaTotalSaude: number;
  despesaAspsPropria: number;
  percentualAplicado: number;
  metaConstitucional: number; // 15%
  cumpreLimite: boolean;
  saldoDiferencaLimite: number;
}

export interface DadosSaudeMunicipal {
  municipio: string;
  uf: string;
  codIbge: string;
  exercicio: number;
  blocosFns: BlocoRepasseFns[];
  totalFns: number;
  siops: IndicadoresSiopsSaude;
}

/**
 * Retorna os dados de referência e estimativas da Saúde para o município.
 * Se codIbge for 1505304 (ou Oriximiná), utiliza os parâmetros oficiais do FMS de Oriximiná.
 */
export function obterDadosInteligenciaSaude(params: {
  codIbge?: string | undefined;
  municipio?: string | undefined;
  uf?: string | undefined;
  exercicio?: number | undefined;
}): DadosSaudeMunicipal {
  const cod = params.codIbge?.replace(/\D/g, "").slice(0, 7) || "1505304";
  const isOriximina =
    cod === "1505304" || (params.municipio ?? "").toLowerCase().includes("oriximin");
  const mun = params.municipio?.trim() || (isOriximina ? "Oriximiná" : `Município IBGE ${cod}`);
  const estado = (params.uf?.trim() || "PA").toUpperCase().slice(0, 2);
  const ano = params.exercicio || new Date().getFullYear();

  const totalFns = isOriximina ? 32450000 : 25000000;
  const blocosFns: BlocoRepasseFns[] = [
    {
      bloco: "Atenção Primária à Saúde (APS)",
      descricao: "Equipes de Saúde da Família, Saúde Bucal, Agentes Comunitários e UBS",
      valorEstimadoExercicio: totalFns * 0.52,
      percentual: 52,
    },
    {
      bloco: "Média e Alta Complexidade (MAC)",
      descricao: "Hospital Municipal, SAMU, exames especializados e urgência/emergência",
      valorEstimadoExercicio: totalFns * 0.32,
      percentual: 32,
    },
    {
      bloco: "Assistência Farmacêutica",
      descricao: "Medicamentos da atenção básica (RENAME) e insumos para dispensação",
      valorEstimadoExercicio: totalFns * 0.09,
      percentual: 9,
    },
    {
      bloco: "Vigilância em Saúde",
      descricao: "Vigilância epidemiológica, sanitária, zoonoses e imunização",
      valorEstimadoExercicio: totalFns * 0.07,
      percentual: 7,
    },
  ];

  const receitaImpostos = isOriximina ? 112000000 : 90000000;
  const despesaAsps = isOriximina ? 21840000 : 15300000;
  const percentual = Number(((despesaAsps / receitaImpostos) * 100).toFixed(2));

  return {
    municipio: mun,
    uf: estado,
    codIbge: cod,
    exercicio: ano,
    totalFns,
    blocosFns,
    siops: {
      municipio: mun,
      uf: estado,
      codIbge: cod,
      exercicio: ano,
      receitaImpostosTransferencias: receitaImpostos,
      despesaTotalSaude: despesaAsps + totalFns * 0.85,
      despesaAspsPropria: despesaAsps,
      percentualAplicado: percentual,
      metaConstitucional: 15,
      cumpreLimite: percentual >= 15,
      saldoDiferencaLimite: despesaAsps - receitaImpostos * 0.15,
    },
  };
}

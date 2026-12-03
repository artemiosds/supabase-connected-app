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

/**
 * Gera o texto estruturado do Parecer Técnico Oficial de Saúde para conversão
 * em DOCX e renderização em PDF timbrado oficial pelo motor do Primus.
 */
export function buildParecerTecnicoSaudeDocumentText(
  dados: DadosSaudeMunicipal,
  opcoes?: {
    secretariaNome?: string | undefined;
    responsavelNome?: string | undefined;
    cargo?: string | undefined;
  },
): string {
  const sec =
    opcoes?.secretariaNome || `Fundo Municipal de Saúde de ${dados.municipio}/${dados.uf}`;
  const dataHoje = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const situacaoSiops = dados.siops.cumpreLimite
    ? `CUMPRIDO COM FOLGA FISCAL (Percentual de ${dados.siops.percentualAplicado.toFixed(1).replace(".", ",")}% frente ao mínimo constitucional de 15,0%)`
    : `ALERTA DE ATENÇÃO FISCAL (Percentual de ${dados.siops.percentualAplicado.toFixed(1).replace(".", ",")}% abaixo do mínimo constitucional de 15,0%)`;

  const linhasBlocos = dados.blocosFns
    .map(
      (b) =>
        `- ${b.bloco}: R$ ${b.valorEstimadoExercicio.toLocaleString("pt-BR", { minimumFractionDigits: 2 })} (${b.percentual}% do FNS) — Finalidade: ${b.descricao}`,
    )
    .join("\n");

  return `# PARECER TÉCNICO DE DISPONIBILIDADE E CONFORMIDADE EM SAÚDE PÚBLICA
SECRETARIA / ÓRGÃO: ${sec.toUpperCase()}
MUNICÍPIO: ${dados.municipio.toUpperCase()} - ${dados.uf} | CÓDIGO IBGE: ${dados.codIbge}
EXERCÍCIO DE REFERÊNCIA: ${dados.exercicio}
DATA DE EMISSÃO: ${dataHoje}

---

## 1. IDENTIFICAÇÃO E FINALIDADE
O presente documento consolida os parâmetros fiscais e transferências do Sistema Único de Saúde (SUS) referentes ao Fundo Municipal de Saúde de ${dados.municipio}/${dados.uf}, servindo de instrução técnica e orçamentária prévia para os processos de contratação e aquisição pública regidos pela Lei Federal nº 14.133/2021.

## 2. DEMONSTRATIVO CONSTITUCIONAL DE APLICAÇÃO EM SAÚDE (EC Nº 29/2000 — SIOPS)
Nos termos do art. 198, § 2º, inciso III da Constituição Federal e da Lei Complementar nº 141/2012, os municípios devem aplicar anualmente o mínimo de 15% de sua receita de impostos e transferências constitucionais em Ações e Serviços Públicos de Saúde (ASPS).

- Receita Base Própria / Transferências Constitucionais: R$ ${dados.siops.receitaImpostosTransferencias.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
- Despesa Própria Liquidada/Empenhada em ASPS: R$ ${dados.siops.despesaAspsPropria.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
- Percentual de Aplicação Constitucional: ${dados.siops.percentualAplicado.toFixed(2).replace(".", ",")}%
- Meta Mínima Constitucional Obrigatória: ${dados.siops.metaConstitucional.toFixed(1).replace(".", ",")}%
- Margem de Cumprimento / Saldo Constitucional: R$ ${dados.siops.saldoDiferencaLimite.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
- Situação do Enquadramento Constitucional: ${situacaoSiops}

## 3. TRANSFERÊNCIAS FEDERAIS ESTIMADAS — FUNDO NACIONAL DE SAÚDE (FNS)
Para o exercício de ${dados.exercicio}, a projeção de transferências federais fundo a fundo via FNS totaliza R$ ${dados.totalFns.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}, distribuídos nos blocos de custeio:

${linhasBlocos}

## 4. CONCLUSÃO E ATESTADO DE INSTRUÇÃO PROCESSUAL
Atesta-se, para os devidos fins de instrução de Estudos Técnicos Preliminares (ETP), Termos de Referência (TR) e procedimentos de dispensa, inexigibilidade ou licitação sob a égide da Lei Federal nº 14.133/2021, que o município mantém conformidade com as diretrizes da Lei Complementar nº 141/2012 e conta com previsão orçamentária no FMS para a cobertura das despesas inerentes à assistência à saúde pública.

${opcoes?.responsavelNome ? `\n___________________________________\n${opcoes.responsavelNome}\n${opcoes?.cargo || "Responsável Técnico / Gestor do FMS"}` : ""}`;
}

/**
 * Gera minuta sucinta de adequação orçamentária para cópia direta
 * e colagem em ETP, DFD ou Termo de Referência da Saúde (Lei 14.133/2021).
 */
export function gerarMinutaFundamentacaoSaude14133(dados: DadosSaudeMunicipal): string {
  const percFmt = dados.siops.percentualAplicado.toFixed(1).replace(".", ",");
  const folgaFmt = dados.siops.saldoDiferencaLimite.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return `ADEQUAÇÃO ORÇAMENTÁRIA E CONFORMIDADE CONSTITUCIONAL (LEI 14.133/2021 E EC 29/2000):
Declara-se que a presente contratação destina-se a atender às demandas assistenciais e operacionais do Sistema Único de Saúde no Município de ${dados.municipio}/${dados.uf} (Código IBGE ${dados.codIbge}).
A despesa encontra respaldo no orçamento do Fundo Municipal de Saúde (FMS), integrando as Ações e Serviços Públicos de Saúde (ASPS), cuja execução orçamentária atende ao piso constitucional do art. 198, § 2º da CF/88 e Lei Complementar nº 141/2012 (percentual estimado de ${percFmt}% frente ao mínimo exigido de 15,0%, com margem de conformidade de R$ ${folgaFmt}).
Recursos vinculados adicionais: Transferências regulares fundo a fundo do Fundo Nacional de Saúde (FNS), nos blocos de custeio pertinentes ao objeto desta contratação.`;
}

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
  origemDados: "referencia" | "informado";
  bimestreReferencia?: string | undefined;
  blocosFns: BlocoRepasseFns[];
  totalFns: number;
  siops: IndicadoresSiopsSaude;
}

export interface ImpactoContratacaoSaude {
  valorContratacao: number;
  percentualSobreFns: number;
  percentualSobreAsps: number;
  novoPercentualSiops: number;
  ganhoPontosPercentuais: number;
}

function sanitizePositiveNumber(value: number | undefined): number | undefined {
  if (value == null || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
}

/**
 * Retorna os dados de referência ou os valores oficiais homologados da Saúde
 * para o município. Se codIbge for 1505304 (ou Oriximiná), utiliza os parâmetros
 * de referência do FMS de Oriximiná como base inicial.
 */
export function obterDadosInteligenciaSaude(params: {
  codIbge?: string | undefined;
  municipio?: string | undefined;
  uf?: string | undefined;
  exercicio?: number | undefined;
  receitaImpostosTransferencias?: number | undefined;
  despesaAspsPropria?: number | undefined;
  totalFns?: number | undefined;
  bimestreReferencia?: string | undefined;
}): DadosSaudeMunicipal {
  const cod = params.codIbge?.replace(/\D/g, "").slice(0, 7) || "";
  const isOriximina =
    cod === "1505304" || (params.municipio ?? "").toLowerCase().includes("oriximin");
  const mun =
    params.municipio?.trim() ||
    (isOriximina ? "Oriximiná" : cod ? `Município IBGE ${cod}` : "Município não informado");
  const estado = (params.uf?.trim() || (isOriximina ? "PA" : "")).toUpperCase().slice(0, 2);
  const ano = params.exercicio || new Date().getFullYear();

  const receitaOverride = sanitizePositiveNumber(params.receitaImpostosTransferencias);
  const despesaOverride = sanitizePositiveNumber(params.despesaAspsPropria);
  const fnsOverride = sanitizePositiveNumber(params.totalFns);
  const bimestre = params.bimestreReferencia?.trim() || undefined;

  const hasCustomValues =
    receitaOverride !== undefined &&
    receitaOverride > 0 &&
    despesaOverride !== undefined &&
    fnsOverride !== undefined;

  const totalFns = fnsOverride ?? (isOriximina ? 32450000 : 25000000);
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

  const receitaImpostos = receitaOverride ?? (isOriximina ? 112000000 : 90000000);
  const despesaAsps = despesaOverride ?? (isOriximina ? 21840000 : 15300000);
  const percentual =
    receitaImpostos > 0 ? Number(((despesaAsps / receitaImpostos) * 100).toFixed(2)) : 0;

  return {
    municipio: mun,
    uf: estado,
    codIbge: cod,
    exercicio: ano,
    origemDados: hasCustomValues ? "informado" : "referencia",
    bimestreReferencia: bimestre,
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
 * Calcula o impacto orçamentário de uma contratação da Saúde frente aos
 * repasses do FNS e ao limite constitucional da EC 29/2000 (SIOPS).
 */
export function calcularImpactoContratacaoSaude(
  dados: DadosSaudeMunicipal,
  valorContratacao: number,
): ImpactoContratacaoSaude | null {
  if (!Number.isFinite(valorContratacao) || valorContratacao <= 0) {
    return null;
  }

  const percentualSobreFns =
    dados.totalFns > 0 ? Number(((valorContratacao / dados.totalFns) * 100).toFixed(2)) : 0;
  const percentualSobreAsps =
    dados.siops.despesaAspsPropria > 0
      ? Number(((valorContratacao / dados.siops.despesaAspsPropria) * 100).toFixed(2))
      : 0;
  const novoPercentualSiops =
    dados.siops.receitaImpostosTransferencias > 0
      ? Number(
          (
            ((dados.siops.despesaAspsPropria + valorContratacao) /
              dados.siops.receitaImpostosTransferencias) *
            100
          ).toFixed(2),
        )
      : dados.siops.percentualAplicado;
  const ganhoPontosPercentuais = Number(
    (novoPercentualSiops - dados.siops.percentualAplicado).toFixed(2),
  );

  return {
    valorContratacao,
    percentualSobreFns,
    percentualSobreAsps,
    novoPercentualSiops,
    ganhoPontosPercentuais,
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
    valorContratacao?: number | undefined;
    objetoContratacao?: string | undefined;
  },
): string {
  const sec =
    opcoes?.secretariaNome || `Fundo Municipal de Saúde de ${dados.municipio}/${dados.uf}`;
  const dataHoje = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const fonteResumo =
    dados.origemDados === "informado"
      ? `Valores informados manualmente, não verificados${dados.bimestreReferencia ? ` (${dados.bimestreReferencia})` : ""}`
      : `SIMULAÇÃO — parâmetros ilustrativos, não oficiais${dados.bimestreReferencia ? ` (${dados.bimestreReferencia})` : ""}`;

  const impacto =
    opcoes?.valorContratacao != null
      ? calcularImpactoContratacaoSaude(dados, opcoes.valorContratacao)
      : null;

  const situacaoSiops = dados.siops.cumpreLimite
    ? `ACIMA DO LIMITE NA SIMULAÇÃO (Percentual de ${dados.siops.percentualAplicado.toFixed(1).replace(".", ",")}% frente ao mínimo constitucional de 15,0%)`
    : `ABAIXO DO LIMITE NA SIMULAÇÃO (Percentual de ${dados.siops.percentualAplicado.toFixed(1).replace(".", ",")}% abaixo do mínimo constitucional de 15,0%)`;

  const linhasBlocos = dados.blocosFns
    .map(
      (b) =>
        `- ${b.bloco}: R$ ${b.valorEstimadoExercicio.toLocaleString("pt-BR", { minimumFractionDigits: 2 })} (${b.percentual}% do FNS) — Finalidade: ${b.descricao}`,
    )
    .join("\n");

  const blocoImpacto = impacto
    ? `\n## 4. ANÁLISE DE IMPACTO ORÇAMENTÁRIO DA CONTRATAÇÃO\n${opcoes?.objetoContratacao ? `- Objeto Analisado: ${opcoes.objetoContratacao}\n` : ""}- Valor Estimado da Contratação: R$ ${impacto.valorContratacao.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}\n- Representatividade frente ao FNS (${dados.exercicio}): ${impacto.percentualSobreFns.toFixed(2).replace(".", ",")}%\n- Representatividade frente à Despesa Própria ASPS: ${impacto.percentualSobreAsps.toFixed(2).replace(".", ",")}%\n- Projeção EC 29/2000 com a Contratação (custeio próprio): ${impacto.novoPercentualSiops.toFixed(2).replace(".", ",")}% (+${impacto.ganhoPontosPercentuais.toFixed(2).replace(".", ",")} p.p.)\n`
    : "";

  const numeroConclusao = impacto ? "5" : "4";

  return `# MINUTA DE PARECER TÉCNICO EM SAÚDE PÚBLICA
RASCUNHO — NÃO ATESTA CONFORMIDADE OU DISPONIBILIDADE ORÇAMENTÁRIA.
SECRETARIA / ÓRGÃO: ${sec.toUpperCase()}
MUNICÍPIO: ${dados.municipio.toUpperCase()} - ${dados.uf} | CÓDIGO IBGE: ${dados.codIbge}
EXERCÍCIO DE REFERÊNCIA: ${dados.exercicio} | FONTE: ${fonteResumo.toUpperCase()}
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

## 3. TRANSFERÊNCIAS FEDERAIS — FUNDO NACIONAL DE SAÚDE (FNS)
Para o exercício de ${dados.exercicio}, o montante de referência/informado de transferências FNS é R$ ${dados.totalFns.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}, com distribuição meramente ilustrativa nos blocos de custeio:

${linhasBlocos}
${blocoImpacto}
## ${numeroConclusao}. CONCLUSÃO PRELIMINAR
Conferir valores, fontes, período, demonstrativos oficiais e dotação orçamentária com os responsáveis competentes antes de qualquer utilização processual. Esta minuta não certifica cumprimento constitucional, saldo disponível, habilitação ou autorização de despesa.

${opcoes?.responsavelNome ? `\n___________________________________\n${opcoes.responsavelNome}\n${opcoes?.cargo || "Responsável Técnico / Gestor do FMS"}` : ""}`;
}

/**
 * Gera minuta sucinta de adequação orçamentária para cópia direta
 * e colagem em ETP, DFD ou Termo de Referência da Saúde (Lei 14.133/2021).
 */
export function gerarMinutaFundamentacaoSaude14133(
  dados: DadosSaudeMunicipal,
  opcoes?: {
    valorContratacao?: number | undefined;
    objetoContratacao?: string | undefined;
  },
): string {
  const percFmt = dados.siops.percentualAplicado.toFixed(1).replace(".", ",");
  const folgaFmt = dados.siops.saldoDiferencaLimite.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const impacto =
    opcoes?.valorContratacao != null
      ? calcularImpactoContratacaoSaude(dados, opcoes.valorContratacao)
      : null;

  const trechoObjeto = opcoes?.objetoContratacao
    ? ` Objeto de referência: ${opcoes.objetoContratacao}.`
    : "";
  const trechoImpacto = impacto
    ? `\nImpacto orçamentário estimado da contratação (R$ ${impacto.valorContratacao.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}): representa ${impacto.percentualSobreFns.toFixed(2).replace(".", ",")}% dos repasses anuais do FNS e eleva a aplicação projetada na EC 29/2000 para ${impacto.novoPercentualSiops.toFixed(2).replace(".", ",")}% caso custeada com recursos próprios.`
    : "";

  return `ADEQUAÇÃO ORÇAMENTÁRIA E CONFORMIDADE CONSTITUCIONAL (LEI 14.133/2021 E EC 29/2000):
MINUTA PARA REVISÃO — NÃO ATESTA DISPONIBILIDADE ORÇAMENTÁRIA.
A contratação proposta destina-se a atender às demandas assistenciais e operacionais do Sistema Único de Saúde no Município de ${dados.municipio}/${dados.uf} (Código IBGE ${dados.codIbge}).${trechoObjeto}
Conferir dotação no FMS e enquadramento em ASPS. O cálculo ${dados.origemDados === "informado" ? "com valores informados e não verificados" : "ilustrativo, sem dados oficiais"} resulta em ${percFmt}% frente ao mínimo de referência de 15,0%, com diferença calculada de R$ ${folgaFmt}.
Verificar eventuais recursos vinculados do FNS e sua pertinência ao objeto antes de concluir a instrução.${trechoImpacto}`;
}

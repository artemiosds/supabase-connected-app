// =============================================================================
// supplier-risk.ts — Motor Determinístico de Risco e Compliance de Fornecedores
// Inspirado em mcp-fiscal-brasil (compliance.py + supplier.py) & Lei 14.133/2021
// =============================================================================

export type NivelRiscoFornecedor = "baixo" | "medio" | "alto" | "critico";
export type RecomendacaoFornecedor = "aprovar" | "aprovar_com_ressalvas" | "investigar" | "recusar";

export interface FatorRiscoFornecedor {
  titulo: string;
  detalhe: string;
  impacto: number;
  severidade: "info" | "atencao" | "alto" | "critico";
}

export interface EntradaScoreRisco {
  situacaoCadastral?: string | null;
  dataAbertura?: string | null;
  capitalSocial?: number | null;
  valorReferenciaContrato?: number | null;
  sicafHabilitado?: boolean | null;
  sicafCertidoesVencidas?: number;
  sancoesVigentes?: number;
  regularidadesIrregulares?: number;
  documentosVencidos?: number;
  tarefasCriticas?: number;
  sociosCompartilhados?: string[];
  dataReferenciaIso?: string;
}

export interface ResultadoScoreRisco {
  score: number;
  nivel: NivelRiscoFornecedor;
  recomendacao: RecomendacaoFornecedor;
  rotuloRecomendacao: string;
  fatores: FatorRiscoFornecedor[];
}

function diasEntreIso(inicioIso: string, fimIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(inicioIso) || !/^\d{4}-\d{2}-\d{2}/.test(fimIso)) {
    return null;
  }
  const t1 = Date.parse(`${inicioIso.slice(0, 10)}T00:00:00Z`);
  const t2 = Date.parse(`${fimIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.round((t2 - t1) / 86_400_000);
}

export function normalizarNomeSocio(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function detectarSociosCompartilhados(
  sociosAlvo: Array<{ name: string }>,
  outrosFornecedores: Array<{ legal_name: string; cnpj: string; socios: Array<{ name: string }> }>,
): Array<{ socio: string; fornecedor: string; cnpj: string }> {
  const mapaAlvo = new Map<string, string>();
  for (const s of sociosAlvo) {
    const norm = normalizarNomeSocio(s.name);
    // Ignora nomes mascarados como "L*** A******" com menos de 2 palavras legíveis sem asterisco
    if (norm.length >= 6 && !norm.includes("***")) {
      mapaAlvo.set(norm, s.name.trim());
    }
  }
  if (mapaAlvo.size === 0) return [];

  const achados: Array<{ socio: string; fornecedor: string; cnpj: string }> = [];
  for (const outro of outrosFornecedores) {
    for (const s of outro.socios) {
      const norm = normalizarNomeSocio(s.name);
      const original = mapaAlvo.get(norm);
      if (original) {
        achados.push({
          socio: original,
          fornecedor: outro.legal_name,
          cnpj: outro.cnpj,
        });
      }
    }
  }
  return achados;
}

export function calcularScoreRiscoFornecedor(entrada: EntradaScoreRisco): ResultadoScoreRisco {
  let score = 100;
  const fatores: FatorRiscoFornecedor[] = [];
  const hojeIso = entrada.dataReferenciaIso ?? new Date().toISOString().slice(0, 10);

  const sitUpper = (entrada.situacaoCadastral ?? "").trim().toUpperCase();
  if (sitUpper) {
    if (sitUpper.includes("BAIXAD") || sitUpper.includes("INAPT") || sitUpper.includes("NUL")) {
      score -= 60;
      fatores.push({
        titulo: `Situação cadastral crítica na RFB (${entrada.situacaoCadastral})`,
        detalhe: "Empresa inapta, baixada ou nula não pode contratar com a Administração.",
        impacto: -60,
        severidade: "critico",
      });
    } else if (sitUpper.includes("SUSPENS")) {
      score -= 35;
      fatores.push({
        titulo: `Situação cadastral suspensa na RFB (${entrada.situacaoCadastral})`,
        detalhe: "Cadastro suspenso na Receita Federal exige saneamento prévio.",
        impacto: -35,
        severidade: "alto",
      });
    } else if (sitUpper.includes("ATIVA")) {
      fatores.push({
        titulo: "Cadastro ativo na Receita Federal",
        detalhe: "Situação cadastral regularizada na RFB.",
        impacto: 0,
        severidade: "info",
      });
    }
  }

  const sancoes = entrada.sancoesVigentes ?? 0;
  if (sancoes > 0) {
    score -= 45;
    fatores.push({
      titulo: `${sancoes} sanção(ões) vigente(s) registrada(s)`,
      detalhe: "Há impedimento ou penalidade ativa que restringe contratação ou pagamento.",
      impacto: -45,
      severidade: "critico",
    });
  }

  const irreg = entrada.regularidadesIrregulares ?? 0;
  if (irreg > 0) {
    score -= 40;
    fatores.push({
      titulo: `${irreg} apontamento(s) em bases oficiais (TCU/CEIS/CNEP/CNJ/Certidões)`,
      detalhe: "Consta restrição ou débito fiscal/trabalhista em verificação oficial.",
      impacto: -40,
      severidade: "critico",
    });
  }

  const compartilhados = entrada.sociosCompartilhados ?? [];
  if (compartilhados.length > 0) {
    score -= 20;
    fatores.push({
      titulo: `Sócio compartilhado com ${compartilhados.length} outro(s) fornecedor(es)`,
      detalhe: `Sócios em comum detectados (${compartilhados.slice(0, 3).join(", ")}). Conferir risco de grupo econômico/conluio em cotações.`,
      impacto: -20,
      severidade: "alto",
    });
  }

  if (entrada.dataAbertura) {
    const diasAbertura = diasEntreIso(entrada.dataAbertura, hojeIso);
    if (diasAbertura !== null) {
      if (diasAbertura < 90) {
        score -= 15;
        fatores.push({
          titulo: `Empresa recém-constituída (${diasAbertura} dias)`,
          detalhe:
            "Abertura recente inferior a 90 dias; verificar capacidade operacional (Art. 67).",
          impacto: -15,
          severidade: "alto",
        });
      } else if (diasAbertura < 365) {
        score -= 5;
        fatores.push({
          titulo: `Empresa constituída há menos de 1 ano (${diasAbertura} dias)`,
          detalhe: "Analisar atestados de capacidade técnica compatíveis.",
          impacto: -5,
          severidade: "atencao",
        });
      }
    }
  }

  if (
    typeof entrada.capitalSocial === "number" &&
    entrada.capitalSocial > 0 &&
    typeof entrada.valorReferenciaContrato === "number" &&
    entrada.valorReferenciaContrato > 0 &&
    entrada.capitalSocial < entrada.valorReferenciaContrato * 0.1
  ) {
    score -= 10;
    fatores.push({
      titulo: "Capital social inferior a 10% do volume contratado",
      detalhe: "Avaliar exigência de patrimônio líquido mínimo ou garantia (Art. 69, § 4º).",
      impacto: -10,
      severidade: "atencao",
    });
  }

  const docsVencidos = entrada.documentosVencidos ?? 0;
  if (docsVencidos > 0) {
    const pen = Math.min(15, docsVencidos * 5);
    score -= pen;
    fatores.push({
      titulo: `${docsVencidos} documento(s) vencido(s) no dossiê`,
      detalhe: "Solicitar atualização antes de renovação contratual ou liquidação.",
      impacto: -pen,
      severidade: "atencao",
    });
  }

  const criticas = entrada.tarefasCriticas ?? 0;
  if (criticas > 0) {
    score -= 15;
    fatores.push({
      titulo: `${criticas} pendência(s) crítica(s) em aberto`,
      detalhe: "Existem exigências operacionais/fiscais aguardando regularização.",
      impacto: -15,
      severidade: "alto",
    });
  }

  const sicafVencidas = entrada.sicafCertidoesVencidas ?? 0;
  if (sicafVencidas > 0) {
    const pen = Math.min(12, sicafVencidas * 4);
    score -= pen;
    fatores.push({
      titulo: `${sicafVencidas} certidão(ões) vencida(s) no SICAF`,
      detalhe: "Há níveis vencidos no espelho SICAF (Compras.gov.br).",
      impacto: -pen,
      severidade: "atencao",
    });
  } else if (entrada.sicafHabilitado === true) {
    fatores.push({
      titulo: "Fornecedor ativo e habilitado no SICAF (Compras.gov.br)",
      detalhe: "Cadastro federal validado na base pública de fornecedores.",
      impacto: 0,
      severidade: "info",
    });
  }

  score = Math.max(0, Math.min(100, score));

  let nivel: NivelRiscoFornecedor;
  if (score >= 80 && sancoes === 0 && irreg === 0) nivel = "baixo";
  else if (score >= 60 && sancoes === 0 && irreg === 0) nivel = "medio";
  else if (score >= 30) nivel = "alto";
  else nivel = "critico";

  const recomendacao: RecomendacaoFornecedor =
    nivel === "baixo"
      ? "aprovar"
      : nivel === "medio"
        ? "aprovar_com_ressalvas"
        : nivel === "alto"
          ? "investigar"
          : "recusar";

  const rotuloRecomendacao =
    recomendacao === "aprovar"
      ? "Apto para Contratação"
      : recomendacao === "aprovar_com_ressalvas"
        ? "Aprovar com Ressalvas"
        : recomendacao === "investigar"
          ? "Diligência Necessária"
          : "Impedimento / Recusar";

  return { score, nivel, recomendacao, rotuloRecomendacao, fatores };
}

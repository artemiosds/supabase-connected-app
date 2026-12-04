export type OfficialDossierType =
  | "processo"
  | "pesquisa_precos"
  | "contrato"
  | "conformidade_pncp"
  | "ordem_fornecimento"
  | "termo_recebimento"
  | "habilitacao_fiscal"
  | "sancao_administrativa"
  | "fiscalizacao_contrato"
  | "parecer_saude"
  | "relatorio_executivo";

export interface OfficialDossierItem {
  id: string;
  type: OfficialDossierType;
  title: string;
  referenceNumber: string;
  category: "Processos" | "Contratos" | "Fornecedores" | "Saúde & FMS" | "Executivo";
  date: string;
  responsibleName?: string | undefined;
  badgeLabel: string;
  badgeVariant: "default" | "secondary" | "outline" | "destructive";
  summary: string;
}

export interface UnifiedDossierFilter {
  type?: OfficialDossierType | "all" | undefined;
  query?: string | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
}

/**
 * Filtra e ordena a listagem de dossiês oficiais unificados.
 */
export function filtrarDossiesOficiais(
  itens: OfficialDossierItem[],
  filtro: UnifiedDossierFilter,
): OfficialDossierItem[] {
  const query = filtro.query?.trim().toLowerCase() ?? "";
  const type = filtro.type && filtro.type !== "all" ? filtro.type : null;

  return itens
    .filter((item) => {
      if (type && item.type !== type) return false;
      if (filtro.dateFrom && item.date < filtro.dateFrom) return false;
      if (filtro.dateTo && item.date > filtro.dateTo) return false;
      if (!query) return true;

      return (
        item.title.toLowerCase().includes(query) ||
        item.referenceNumber.toLowerCase().includes(query) ||
        item.summary.toLowerCase().includes(query) ||
        (item.responsibleName?.toLowerCase().includes(query) ?? false)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Agrupa os dossiês por categoria para exibição de sumário / contadores.
 */
export function contarDossiesPorTipo(
  itens: OfficialDossierItem[],
): Record<OfficialDossierType, number> {
  const contagem: Record<OfficialDossierType, number> = {
    processo: 0,
    pesquisa_precos: 0,
    contrato: 0,
    conformidade_pncp: 0,
    ordem_fornecimento: 0,
    termo_recebimento: 0,
    habilitacao_fiscal: 0,
    sancao_administrativa: 0,
    fiscalizacao_contrato: 0,
    parecer_saude: 0,
    relatorio_executivo: 0,
  };

  for (const item of itens) {
    if (contagem[item.type] !== undefined) {
      contagem[item.type] += 1;
    }
  }

  return contagem;
}

/**
 * Obtém os metadados visuais de cada tipo de dossiê oficial.
 */
export function getMetadadosTipoDossie(type: OfficialDossierType): {
  label: string;
  descricao: string;
  formatoPadrao: "A4 Retrato" | "A4 Paisagem";
} {
  switch (type) {
    case "processo":
      return {
        label: "Dossiê do Processo (TCE)",
        descricao:
          "Autos completos com pesquisa de preços, propostas e histórico (Lei 14.133/2021).",
        formatoPadrao: "A4 Retrato",
      };
    case "pesquisa_precos":
      return {
        label: "Pesquisa & Preços (Art. 23)",
        descricao:
          "Certidão técnica de estimativa de preços, análise de dispersão e saneamento IQR (IN 65/2021).",
        formatoPadrao: "A4 Retrato",
      };
    case "contrato":
      return {
        label: "Dossiê do Contrato & Aditivos",
        descricao: "Espelho contratual com itens, saldo de empenho e termos aditivos.",
        formatoPadrao: "A4 Retrato",
      };
    case "conformidade_pncp":
      return {
        label: "Conformidade PNCP (Art. 94)",
        descricao:
          "Certidão oficial de eficácia e publicidade no Portal Nacional de Contratações Públicas (Lei 14.133/2021).",
        formatoPadrao: "A4 Retrato",
      };
    case "ordem_fornecimento":
      return {
        label: "Ordem de Fornecimento (OF)",
        descricao: "Documento oficial de requisição e entrega de bens e serviços.",
        formatoPadrao: "A4 Retrato",
      };
    case "termo_recebimento":
      return {
        label: "Termo de Recebimento (Art. 140)",
        descricao:
          "Recebimento Provisório (TRP) e Definitivo (TRD) com conferência sanitária e cadeia de frio.",
        formatoPadrao: "A4 Retrato",
      };
    case "habilitacao_fiscal":
      return {
        label: "Capa de Habilitação & CNDs",
        descricao: "Regularidade fiscal Art. 68 com certidões e comprovante CNPJ.",
        formatoPadrao: "A4 Retrato",
      };
    case "sancao_administrativa":
      return {
        label: "Despacho de Sanção (Art. 156)",
        descricao:
          "Despacho decisório de penalidade administrativa com dosimetria e prazo recursal (Lei 14.133/2021).",
        formatoPadrao: "A4 Retrato",
      };
    case "fiscalizacao_contrato":
      return {
        label: "Fiscalização & Livro (Art. 117)",
        descricao:
          "Registro informatizado de vistorias, ocorrências e notificações da execução contratual (Lei 14.133/2021).",
        formatoPadrao: "A4 Retrato",
      };
    case "parecer_saude":
      return {
        label: "Parecer Técnico de Saúde (FMS)",
        descricao: "Fundamentação orçamentária com repasses FNS e limites SIOPS (EC 29).",
        formatoPadrao: "A4 Paisagem",
      };
    case "relatorio_executivo":
      return {
        label: "Relatório Executivo Timbrado",
        descricao: "Consolidado de compras, atas e indicadores para auditoria.",
        formatoPadrao: "A4 Paisagem",
      };
  }
}

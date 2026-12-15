import type { AiFeatureKey } from "./ai-capabilities";

type ModuleGuide = {
  title: string;
  steps: readonly string[];
  feature: AiFeatureKey;
};

const guides: Readonly<Record<string, ModuleGuide>> = {
  "/painel": {
    title: "Painel de trabalho",
    steps: [
      "Confira suas tarefas e prazos.",
      "Use os atalhos para abrir o registro correspondente.",
      "Revise alertas antes de tomar providências.",
    ],
    feature: "tasks",
  },
  "/pca": {
    title: "Plano de Contratações Anual",
    steps: [
      "Cadastre a demanda e a unidade solicitante.",
      "Encaminhe para a análise dos responsáveis.",
      "Converta a demanda aprovada em processo quando autorizado.",
    ],
    feature: "documents",
  },
  "/processos": {
    title: "Processos de contratação",
    steps: [
      "Selecione o processo e confira sua etapa.",
      "Use Próxima providência para localizar pendências.",
      "Revise os requisitos antes de avançar.",
    ],
    feature: "documents",
  },
  "/fornecedores": {
    title: "Fornecedores",
    steps: [
      "Pesquise por CNPJ ou razão social.",
      "Confira os dados cadastrais e a ficha do fornecedor.",
      "Revise certidões e documentos antes de utilizar os dados.",
    ],
    feature: "supplier_documents",
  },
  "/contratos": {
    title: "Contratos e atas",
    steps: [
      "Vincule o processo e confira os dados do instrumento.",
      "Acompanhe vigência, saldo e fiscalização.",
      "Use as centrais internas para revisar renovações e aditivos.",
    ],
    feature: "contract_monitoring",
  },
  "/documentos": {
    title: "Documentos e vencimentos",
    steps: [
      "Escolha o modelo e o registro vinculado.",
      "Confira campos pendentes e a prévia.",
      "Encaminhe para revisão e assinatura conforme as permissões.",
    ],
    feature: "documents",
  },
  "/fluxos": {
    title: "Fluxos personalizados",
    steps: [
      "Localize o fluxo em andamento.",
      "Confira responsáveis e prazos.",
      "Registre a conclusão das etapas conforme o trabalho realizado.",
    ],
    feature: "tasks",
  },
  "/relatorios": {
    title: "Relatórios",
    steps: [
      "Confira a Secretaria ativa.",
      "Selecione os filtros disponíveis.",
      "Revise o período e os indicadores antes de exportar.",
    ],
    feature: "assistant",
  },
  "/configuracoes": {
    title: "Configurações",
    steps: [
      "Confira a ficha institucional.",
      "Revise as opções disponíveis ao seu perfil.",
      "Teste as integrações antes de iniciar o uso operacional.",
    ],
    feature: "assistant",
  },
};

export function getModuleGuide(pathname: string): ModuleGuide | undefined {
  const path = pathname.replace(/\/$/, "");
  return Object.hasOwn(guides, path) ? guides[path] : undefined;
}

export function preferredAiFeature(
  pathname: string,
  allowed: readonly AiFeatureKey[],
): AiFeatureKey | "" {
  const preferred = getModuleGuide(pathname)?.feature;
  return preferred && allowed.includes(preferred) ? preferred : (allowed[0] ?? "");
}

/** A URL is a hint, not an authorization decision. Match only scoped query results. */
export function contextualRecordCandidate(
  pathname: string,
  search: string,
  feature: AiFeatureKey,
): string {
  const path = pathname.replace(/\/$/, "");
  let parameter: string | undefined;
  if (
    (path === "/processos" || path === "/documentos") &&
    (feature === "documents" || feature === "price_research")
  ) {
    parameter = "processo";
  } else if (path === "/fornecedores" && feature === "supplier_documents") {
    parameter = "fornecedor";
  } else if (
    path === "/contratos" &&
    (feature === "contract_monitoring" || feature === "delivery_receiving")
  ) {
    parameter = "contrato";
  }
  if (!parameter) return "";
  return new URLSearchParams(search).get(parameter) ?? "";
}

export function contextualRecordId(
  pathname: string,
  search: string,
  feature: AiFeatureKey,
  allowedIds: readonly string[],
): string {
  const candidate = contextualRecordCandidate(pathname, search, feature);
  return candidate && allowedIds.includes(candidate) ? candidate : "";
}
